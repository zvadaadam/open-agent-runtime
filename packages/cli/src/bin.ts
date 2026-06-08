#!/usr/bin/env node
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createAdapter, type AdapterName } from "@zvadaadam/agent-workflow-adapters";
import { createRunId, runWorkflow } from "@zvadaadam/agent-workflow-runtime";
import { startWorkflowRunServer, type WorkflowRunServer } from "@zvadaadam/agent-workflow-server";
import { formatWorkflowAuthoringGuide } from "@zvadaadam/agent-workflow-sdk";
import type { TimedWorkflowEvent } from "@zvadaadam/agent-workflow-core";

interface RunCliOptions {
  command: "run";
  harnessPath: string;
  runId?: string;
  runsRoot?: string;
  cwd?: string;
  concurrency?: number;
  args: Record<string, string>;
  adapter: AdapterName;
  model?: string;
  effort?: string;
  quiet: boolean;
  ui: boolean;
  uiExitOnComplete: boolean;
  port?: number;
  host?: string;
}

interface ServeCliOptions {
  command: "serve";
  runsRoot?: string;
  cwd?: string;
  port?: number;
  host?: string;
}

type CliOptions = RunCliOptions | ServeCliOptions;

export async function main(argv = process.argv.slice(2)): Promise<void> {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log(usage());
    return;
  }

  if (argv[0] === "guide") {
    if (argv.length > 1) {
      throw new Error("The guide command does not accept arguments.");
    }
    console.log(formatWorkflowAuthoringGuide());
    return;
  }

  const options = parseArgs(argv);
  if (options.command === "serve") {
    await serve(options);
    return;
  }

  await run(options);
}

async function run(options: RunCliOptions): Promise<void> {
  let server: WorkflowRunServer | undefined;
  const runId = options.runId ?? (options.ui ? createRunId() : undefined);

  if (options.ui) {
    server = await startWorkflowRunServer({
      workspaceRoot: options.cwd ?? process.cwd(),
      ...(options.runsRoot === undefined ? {} : { runtimeRoot: options.runsRoot }),
      ...(options.host === undefined ? {} : { host: options.host }),
      ...(options.port === undefined ? {} : { port: options.port }),
    });
    console.log(`workflow console: ${server.urlForRun(runId)}`);
  }

  const runOptions = {
    harnessPath: options.harnessPath,
    args: options.args,
    adapter: createAdapter(options.adapter, {
      ...(options.model === undefined ? {} : { model: options.model }),
      ...(options.effort === undefined ? {} : { effort: options.effort }),
    }),
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(runId === undefined ? {} : { runId }),
    ...(options.runsRoot === undefined ? {} : { runsRoot: options.runsRoot }),
    ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
    ...(options.quiet ? {} : { onEvent: createProgressPrinter() }),
  };
  try {
    const result = await runWorkflow(runOptions);

    console.log(JSON.stringify(result, null, 2));
    if (server && !options.uiExitOnComplete) {
      console.log(`console still running: ${server.urlForRun(result.runId)}`);
      console.log("press Ctrl-C to stop the console");
      await waitForInterrupt();
    }
  } finally {
    if (server) {
      await server.close();
    }
  }
}

function parseArgs(argv: string[]): CliOptions {
  const [command, ...rest] = argv;
  if (command === "serve") {
    return parseServeArgs(rest);
  }
  if (command === "run") {
    return parseRunArgs(rest);
  }
  throw new Error(usage());
}

function parseRunArgs(argv: string[]): RunCliOptions {
  const [harnessPath, ...rest] = argv;
  if (!harnessPath) {
    throw new Error(usage());
  }

  const options: RunCliOptions = {
    command: "run",
    harnessPath,
    args: {},
    adapter: "mock",
    quiet: false,
    ui: false,
    uiExitOnComplete: false,
  };

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token) {
      continue;
    }

    if (token === "--run-id") {
      options.runId = requireValue(rest, ++index, token);
      continue;
    }
    if (token === "--runs-root") {
      options.runsRoot = requireValue(rest, ++index, token);
      continue;
    }
    if (token === "--cwd") {
      options.cwd = requireValue(rest, ++index, token);
      continue;
    }
    if (token === "--concurrency") {
      options.concurrency = Number.parseInt(requireValue(rest, ++index, token), 10);
      continue;
    }
    if (token === "--arg") {
      const raw = requireValue(rest, ++index, token);
      const equals = raw.indexOf("=");
      if (equals < 1) {
        throw new Error(`Expected --arg key=value, got ${raw}`);
      }
      options.args[raw.slice(0, equals)] = raw.slice(equals + 1);
      continue;
    }
    if (token === "--adapter") {
      options.adapter = parseAdapter(requireValue(rest, ++index, token));
      continue;
    }
    if (token === "--model") {
      options.model = requireValue(rest, ++index, token);
      continue;
    }
    if (token === "--effort") {
      options.effort = parseEffort(requireValue(rest, ++index, token));
      continue;
    }
    if (token === "--quiet") {
      options.quiet = true;
      continue;
    }
    if (token === "--ui") {
      options.ui = true;
      continue;
    }
    if (token === "--ui-exit-on-complete") {
      options.uiExitOnComplete = true;
      continue;
    }
    if (token === "--port") {
      options.port = Number.parseInt(requireValue(rest, ++index, token), 10);
      continue;
    }
    if (token === "--host") {
      options.host = requireValue(rest, ++index, token);
      continue;
    }

    throw new Error(`Unknown argument: ${token}\n${usage()}`);
  }

  return options;
}

function parseServeArgs(rest: string[]): ServeCliOptions {
  const options: ServeCliOptions = {
    command: "serve",
  };

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token) {
      continue;
    }

    if (token === "--runs-root") {
      options.runsRoot = requireValue(rest, ++index, token);
      continue;
    }
    if (token === "--cwd") {
      options.cwd = requireValue(rest, ++index, token);
      continue;
    }
    if (token === "--port") {
      options.port = Number.parseInt(requireValue(rest, ++index, token), 10);
      continue;
    }
    if (token === "--host") {
      options.host = requireValue(rest, ++index, token);
      continue;
    }

    throw new Error(`Unknown argument: ${token}\n${usage()}`);
  }

  return options;
}

async function serve(options: ServeCliOptions): Promise<void> {
  const server = await startWorkflowRunServer({
    workspaceRoot: options.cwd ?? process.cwd(),
    ...(options.runsRoot === undefined ? {} : { runtimeRoot: options.runsRoot }),
    ...(options.host === undefined ? {} : { host: options.host }),
    ...(options.port === undefined ? {} : { port: options.port }),
  });
  console.log(`workflow console: ${server.url}`);
  console.log("press Ctrl-C to stop the console");
  try {
    await waitForInterrupt();
  } finally {
    await server.close();
  }
}

function parseAdapter(value: string): AdapterName {
  if (value === "mock" || value === "codex" || value === "claude" || value === "ollama") {
    return value;
  }
  throw new Error(`Unsupported adapter '${value}'. Expected mock, codex, claude, or ollama.`);
}

function parseEffort(value: string): string {
  if (value === "low" || value === "medium" || value === "high" || value === "xhigh" || value === "max") {
    return value;
  }
  throw new Error(`Unsupported effort '${value}'. Expected low, medium, high, xhigh, or max.`);
}

function requireValue(values: string[], index: number, flag: string): string {
  const value = values[index];
  if (!value) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

interface CliTaskProgress {
  label: string;
  status: "running" | "cached" | "done" | "failed";
}

function createProgressPrinter(): (record: TimedWorkflowEvent) => void {
  const tasks = new Map<string, CliTaskProgress>();
  let currentPhase = "setup";
  let artifacts = 0;

  return (record: TimedWorkflowEvent): void => {
    const event = record.event;

    if (event.type === "workflow_started") {
      console.log(`[workflow] ${event.harness.name} started`);
      return;
    }

    if (event.type === "phase") {
      currentPhase = event.name;
      console.log(`[phase] ${event.name}`);
      return;
    }

    if (event.type === "log") {
      console.log(`[log] ${event.message}`);
      return;
    }

    if (event.type === "task_started") {
      tasks.set(event.taskId, { label: event.label, status: "running" });
      console.log(`[agent:start] ${event.taskId} ${event.label}`);
      console.log(`[progress] ${formatProgressSnapshot(tasks, currentPhase, artifacts)}`);
      return;
    }

    if (event.type === "task_cached") {
      tasks.set(event.taskId, { label: event.label, status: "cached" });
      console.log(`[agent:cached] ${event.taskId} ${event.label}`);
      console.log(`[progress] ${formatProgressSnapshot(tasks, currentPhase, artifacts)}`);
      return;
    }

    if (event.type === "task_completed") {
      const previous = tasks.get(event.taskId);
      tasks.set(event.taskId, { label: previous?.label ?? event.taskId, status: "done" });
      console.log(`[agent:done] ${event.taskId}`);
      console.log(`[progress] ${formatProgressSnapshot(tasks, currentPhase, artifacts)}`);
      return;
    }

    if (event.type === "task_failed") {
      const previous = tasks.get(event.taskId);
      tasks.set(event.taskId, { label: previous?.label ?? event.taskId, status: "failed" });
      console.log(`[agent:failed] ${event.taskId}`);
      console.log(`[progress] ${formatProgressSnapshot(tasks, currentPhase, artifacts)}`);
      return;
    }

    if (event.type === "artifact") {
      artifacts += 1;
      console.log(`[artifact] ${event.name} -> ${event.path}`);
      console.log(`[progress] ${formatProgressSnapshot(tasks, currentPhase, artifacts)}`);
      return;
    }

    if (event.type === "workflow_completed") {
      console.log(
        `[workflow:done] ${formatProgressSnapshot(tasks, currentPhase, artifacts)} cacheHits=${event.cacheHits} cacheMisses=${event.cacheMisses}`,
      );
    }
  };
}

function formatProgressSnapshot(tasks: Map<string, CliTaskProgress>, currentPhase: string, artifacts: number): string {
  const counts = {
    running: 0,
    done: 0,
    cached: 0,
    failed: 0,
  };

  for (const task of tasks.values()) {
    counts[task.status] += 1;
  }

  return [
    `phase="${currentPhase}"`,
    `agents=${tasks.size}`,
    `running=${counts.running}`,
    `done=${counts.done}`,
    `cached=${counts.cached}`,
    `failed=${counts.failed}`,
    `artifacts=${artifacts}`,
  ].join(" ");
}

function usage(): string {
  return [
    "Usage:",
    "  agent-workflow run <harness.js> [--adapter mock|codex|claude|ollama] [--model name] [--effort low|medium|high|xhigh|max] [--run-id id] [--runs-root dir] [--arg key=value] [--concurrency n] [--quiet] [--ui] [--port n]",
    "  agent-workflow serve [--runs-root dir] [--port n]",
    "  agent-workflow guide",
  ].join("\n");
}

function waitForInterrupt(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      process.off("SIGINT", done);
      process.off("SIGTERM", done);
      resolve();
    };
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
  });
}

function isCliEntrypoint(): boolean {
  const entrypoint = process.argv[1];
  if (!entrypoint) {
    return false;
  }

  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entrypoint);
  } catch {
    return fileURLToPath(import.meta.url) === path.resolve(entrypoint);
  }
}

if (isCliEntrypoint()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
