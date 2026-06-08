import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";

import type { AgentAdapter, AgentEvent, AgentRequest } from "@zvadaadam/agent-workflow-core";

interface ClaudeCodeAdapterOptions {
  claudeBin?: string;
  model?: string;
  effort?: string;
  timeoutMs?: number;
}

interface ClaudeJsonResult {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    [key: string]: unknown;
  };
  total_cost_usd?: number;
  [key: string]: unknown;
}

export class ClaudeCodeAdapter implements AgentAdapter {
  id = "claude-code";
  displayName = "Claude Code Adapter";
  capabilities = {
    streaming: false,
    structuredOutput: false,
    resume: false,
    approvals: false,
    fileEdits: true,
    shell: true,
    worktreeIsolation: false,
    mcp: true,
    customTools: true,
  };

  private readonly claudeBin: string;
  private readonly model: string | undefined;
  private readonly effort: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: ClaudeCodeAdapterOptions = {}) {
    this.claudeBin = options.claudeBin ?? discoverClaudeExecutable().path;
    this.model = options.model ?? process.env.AGENT_RUNTIME_CLAUDE_MODEL;
    this.effort = options.effort ?? process.env.AGENT_RUNTIME_CLAUDE_EFFORT;
    this.timeoutMs = options.timeoutMs ?? numberEnv("AGENT_RUNTIME_CLAUDE_TIMEOUT_MS") ?? 180_000;
  }

  async *start(request: AgentRequest): AsyncIterable<AgentEvent> {
    if (request.schema) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: "ClaudeCodeAdapter does not currently support structured schema output.",
      };
      return;
    }

    const result = await runClaude({
      bin: this.claudeBin,
      cwd: request.cwd,
      args: buildArgs(request, {
        ...(this.model === undefined ? {} : { model: this.model }),
        ...(this.effort === undefined ? {} : { effort: this.effort }),
      }),
      timeoutMs: this.timeoutMs,
    });

    for (const line of result.stderr) {
      yield { type: "adapter_raw_text", taskId: request.taskId, adapter: this.id, stream: "stderr", text: line };
    }

    if (result.stdout.trim()) {
      yield { type: "adapter_raw_text", taskId: request.taskId, adapter: this.id, stream: "stdout", text: result.stdout.trim() };
    }

    if (result.exitCode !== 0) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: `Claude Code exited with code ${result.exitCode} signal ${result.signal ?? "none"}`,
      };
      return;
    }

    let parsed: ClaudeJsonResult;
    try {
      parsed = JSON.parse(result.stdout.trim()) as ClaudeJsonResult;
    } catch (error) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: `Claude Code did not return valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      };
      return;
    }

    yield { type: "adapter_raw_event", taskId: request.taskId, adapter: this.id, payload: parsed };

    if (parsed.is_error) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: typeof parsed.result === "string" ? parsed.result : "Claude Code reported an error result.",
      };
      return;
    }

    const finalText = typeof parsed.result === "string" ? parsed.result.trim() : "";
    if (!finalText) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: "Claude Code completed without a result field.",
      };
      return;
    }

    yield { type: "text_delta", taskId: request.taskId, text: finalText };
    yield {
      type: "task_completed",
      taskId: request.taskId,
      finalText,
      usage: usageFromClaude(parsed),
    };
  }
}

export function discoverClaudeExecutable(): { path: string; version: string } {
  const candidates = [
    process.env.AGENT_RUNTIME_CLAUDE_BIN,
    process.env.CLAUDE_BIN,
    "claude",
    process.env.HOME ? `${process.env.HOME}/.local/bin/claude` : undefined,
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
      "No usable Claude executable found.",
      "Install/login to Claude Code, or set AGENT_RUNTIME_CLAUDE_BIN to an executable path.",
      `Tried: ${failures.join("; ")}`,
    ].join(" "),
  );
}

function buildArgs(request: AgentRequest, options: { model?: string; effort?: string }): string[] {
  const tools = request.tools?.length ? request.tools.join(",") : "";
  const permissionMode = request.sandbox === "workspace-write" || request.sandbox === "full-access"
    ? "bypassPermissions"
    : "dontAsk";
  const args = [
    "-p",
    "--output-format",
    "json",
    "--permission-mode",
    permissionMode,
    "--no-session-persistence",
    "--tools",
    tools,
    "--system-prompt",
    buildSystemPrompt(request),
  ];

  if (options.model ?? request.model) {
    args.push("--model", options.model ?? request.model ?? "");
  }

  if (options.effort) {
    args.push("--effort", options.effort);
  }

  args.push(request.prompt);
  return args;
}

function buildSystemPrompt(request: AgentRequest): string {
  const roleLine = request.role ? `Role: ${request.role}\n` : "";
  return [
    "You are a worker agent called by Open Agent Workflow.",
    "Return only the requested final answer. Do not edit files unless the prompt explicitly asks.",
    "Keep the answer concise and directly usable by the parent workflow.",
    `${roleLine}Task label: ${request.label}`,
  ].join("\n");
}

function usageFromClaude(parsed: ClaudeJsonResult): Record<string, number> {
  const usage = parsed.usage ?? {};
  return {
    input_tokens: numberValue(usage.input_tokens) + numberValue(usage.cache_creation_input_tokens) + numberValue(usage.cache_read_input_tokens),
    output_tokens: numberValue(usage.output_tokens),
    ...(typeof parsed.total_cost_usd === "number" ? { total_cost_usd: parsed.total_cost_usd } : {}),
  };
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function numberEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function runClaude(options: {
  bin: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
}): Promise<{ stdout: string; stderr: string[]; exitCode: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(options.bin, options.args, {
      cwd: options.cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGTERM");
    }, options.timeoutMs);

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    proc.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    proc.on("exit", (exitCode, signal) => {
      clearTimeout(timer);
      resolve({
        stdout,
        stderr: stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
        exitCode,
        signal,
      });
    });
  });
}
