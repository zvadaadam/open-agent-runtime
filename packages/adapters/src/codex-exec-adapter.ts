import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline";

import type { AgentAdapter, AgentEvent, AgentRequest } from "@zvadaadam/agent-workflow-core";

interface CodexExecAdapterOptions {
  codexBin?: string;
  model?: string;
  timeoutMs?: number;
}

interface CodexJsonEvent {
  type?: string;
  item?: Record<string, unknown>;
  usage?: Record<string, number>;
  [key: string]: unknown;
}

export class CodexExecAdapter implements AgentAdapter {
  id = "codex-exec";
  displayName = "Codex Exec Adapter";
  capabilities = {
    streaming: true,
    structuredOutput: false,
    resume: false,
    approvals: false,
    fileEdits: false,
    shell: true,
    worktreeIsolation: false,
    mcp: true,
    customTools: true,
  };

  private readonly codexBin: string;
  private readonly model: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: CodexExecAdapterOptions = {}) {
    this.codexBin = options.codexBin ?? discoverCodexExecutable().path;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? 120_000;
  }

  async *start(request: AgentRequest): AsyncIterable<AgentEvent> {
    if (request.schema) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: "CodexExecAdapter does not currently support structured schema output.",
      };
      return;
    }

    const outputDir = await mkdtemp(path.join(tmpdir(), "agent-runtime-codex-"));
    const outputPath = path.join(outputDir, "last-message.txt");
    const queue = new EventQueue<AgentEvent>();
    let finalText = "";
    let usage: Record<string, number> | undefined;
    const args = this.buildArgs(request, outputPath);

    const proc = spawn(this.codexBin, args, {
      cwd: request.cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const timer = setTimeout(() => {
      proc.kill("SIGTERM");
      queue.push({
        type: "task_failed",
        taskId: request.taskId,
        error: `Codex exec timed out after ${this.timeoutMs}ms`,
      });
      queue.close();
    }, this.timeoutMs);

    readline.createInterface({ input: proc.stdout }).on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;

      let parsed: CodexJsonEvent;
      try {
        parsed = JSON.parse(trimmed) as CodexJsonEvent;
      } catch {
        queue.push({
          type: "adapter_raw_text",
          taskId: request.taskId,
          adapter: this.id,
          stream: "stdout",
          text: trimmed,
        });
        return;
      }

      queue.push({ type: "adapter_raw_event", taskId: request.taskId, adapter: this.id, payload: parsed });
      const mapped = mapCodexEvent(request.taskId, parsed);
      for (const event of mapped.events) {
        queue.push(event);
      }
      if (mapped.finalText) {
        finalText = mapped.finalText;
      }
      if (mapped.usage) {
        usage = mapped.usage;
      }
    });

    readline.createInterface({ input: proc.stderr }).on("line", (line) => {
      const trimmed = line.trim();
      if (trimmed) {
        queue.push({ type: "adapter_raw_text", taskId: request.taskId, adapter: this.id, stream: "stderr", text: trimmed });
      }
    });

    proc.on("error", (error) => {
      clearTimeout(timer);
      queue.push({ type: "task_failed", taskId: request.taskId, error: error.message });
      queue.close();
    });

    proc.on("exit", async (code, signal) => {
      clearTimeout(timer);
      try {
        if (!finalText) {
          finalText = (await readFile(outputPath, "utf8")).trim();
        }
      } catch {
        // The process result below is more useful than a missing fallback file.
      }

      if (code !== 0) {
        queue.push({
          type: "task_failed",
          taskId: request.taskId,
          error: `Codex exec exited with code ${code} signal ${signal ?? "none"}`,
        });
      } else if (!finalText) {
        queue.push({
          type: "task_failed",
          taskId: request.taskId,
          error: "Codex exec completed without a final message.",
        });
      } else {
        queue.push({
          type: "task_completed",
          taskId: request.taskId,
          finalText,
          ...(usage === undefined ? {} : { usage }),
        });
      }

      await rm(outputDir, { recursive: true, force: true });
      queue.close();
    });

    yield* queue;
  }

  private buildArgs(request: AgentRequest, outputPath: string): string[] {
    const args = [
      "--ask-for-approval",
      "never",
      "exec",
      "--ignore-user-config",
      "--ignore-rules",
      "--json",
      "--sandbox",
      request.sandbox ?? "read-only",
      "--skip-git-repo-check",
      "--cd",
      request.cwd,
      "--output-last-message",
      outputPath,
      "--color",
      "never",
    ];

    if (this.model ?? request.model) {
      args.push("--model", this.model ?? request.model ?? "");
    }

    args.push(buildCodexPrompt(request));
    return args;
  }
}

export function discoverCodexExecutable(): { path: string; version: string } {
  const candidates = [
    process.env.AGENT_RUNTIME_CODEX_BIN,
    process.env.CODEX_BIN,
    "codex",
    "/Applications/Codex.app/Contents/Resources/codex",
  ].filter((candidate): candidate is string => Boolean(candidate));

  const failures: string[] = [];
  for (const candidate of candidates) {
    try {
      const version = execFileSync(candidate, ["--version"], {
        encoding: "utf8",
        timeout: 20_000,
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
      return { path: candidate, version };
    } catch (error) {
      failures.push(`${candidate}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new Error(
    [
      "No usable Codex executable found.",
      "Install/login to Codex, or set AGENT_RUNTIME_CODEX_BIN to an executable path.",
      `Tried: ${failures.join("; ")}`,
    ].join(" "),
  );
}

export function mapCodexEvent(
  taskId: string,
  event: CodexJsonEvent,
): { events: AgentEvent[]; finalText?: string; usage?: Record<string, number> } {
  if (event.type === "turn.completed") {
    return {
      events: [],
      ...(event.usage === undefined ? {} : { usage: event.usage }),
    };
  }

  const item = event.item;
  if (!item) {
    return { events: [] };
  }

  if (item.type === "agent_message" && typeof item.text === "string") {
    return {
      finalText: item.text,
      events: [{ type: "text_delta", taskId, text: item.text }],
    };
  }

  if (item.type === "command_execution") {
    const callId = String(item.id ?? `codex-command-${Date.now()}`);
    return {
      events: [
        {
          type: "tool_call_started",
          taskId,
          tool: "codex_command",
          callId,
          input: { command: item.command },
        },
        {
          type: "tool_call_completed",
          taskId,
          callId,
          output: {
            status: item.status,
            exitCode: item.exit_code,
            output: item.aggregated_output,
          },
        },
      ],
    };
  }

  if (item.type === "file_change" && Array.isArray(item.changes)) {
    const events: AgentEvent[] = [];
    for (const change of item.changes) {
      if (!isRecord(change) || typeof change.path !== "string") continue;
      events.push({
        type: "file_changed",
        taskId,
        path: change.path,
        changeType: mapFileChangeKind(change.kind),
      });
    }
    return { events };
  }

  return { events: [] };
}

function buildCodexPrompt(request: AgentRequest): string {
  const roleLine = request.role ? `Role: ${request.role}\n` : "";
  return [
    "You are a worker agent called by Open Agent Workflow.",
    "Return only the requested final answer. Do not edit files unless the prompt explicitly asks.",
    `${roleLine}Task label: ${request.label}`,
    "",
    request.prompt,
  ].join("\n");
}

function mapFileChangeKind(kind: unknown): "created" | "modified" | "deleted" {
  if (kind === "created" || kind === "added") return "created";
  if (kind === "deleted" || kind === "removed") return "deleted";
  return "modified";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

class EventQueue<T> implements AsyncIterable<T> {
  private readonly values: T[] = [];
  private readonly waiters: Array<(value: IteratorResult<T>) => void> = [];
  private closed = false;

  push(value: T): void {
    if (this.closed) {
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter({ done: false, value });
      return;
    }
    this.values.push(value);
  }

  close(): void {
    this.closed = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()?.({ done: true, value: undefined });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const value = this.values.shift();
        if (value !== undefined) {
          return Promise.resolve({ done: false, value });
        }
        if (this.closed) {
          return Promise.resolve({ done: true, value: undefined });
        }
        return new Promise<IteratorResult<T>>((resolve) => this.waiters.push(resolve));
      },
    };
  }
}
