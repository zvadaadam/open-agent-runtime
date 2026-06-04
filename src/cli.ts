#!/usr/bin/env node
import path from "node:path";

import { createAdapter, type AdapterName } from "./adapters.js";
import { createRunId, runWorkflow } from "./runtime.js";
import { startWorkflowRunServer, type WorkflowRunServer } from "./server.js";
import type { TimedWorkflowEvent } from "./types.js";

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
    console.log(`workflow viewer: ${server.urlForRun(runId)}`);
  }

  const runOptions = {
    harnessPath: path.resolve(options.harnessPath),
    args: options.args,
    adapter: createAdapter(options.adapter, options.model === undefined ? {} : { model: options.model }),
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(runId === undefined ? {} : { runId }),
    ...(options.runsRoot === undefined ? {} : { runsRoot: options.runsRoot }),
    ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
    ...(options.quiet ? {} : { onEvent: printEvent }),
  };
  try {
    const result = await runWorkflow(runOptions);

    console.log(JSON.stringify(result, null, 2));
    if (server && !options.uiExitOnComplete) {
      console.log(`viewer still running: ${server.urlForRun(result.runId)}`);
      console.log("press Ctrl-C to stop the viewer");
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
  console.log(`workflow viewer: ${server.url}`);
  console.log("press Ctrl-C to stop the viewer");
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

function requireValue(values: string[], index: number, flag: string): string {
  const value = values[index];
  if (!value) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function printEvent(record: TimedWorkflowEvent): void {
  const event = record.event;
  if (event.type === "phase") {
    console.log(`[phase] ${event.name}`);
    return;
  }
  if (event.type === "log") {
    console.log(`[log] ${event.message}`);
    return;
  }
  if (event.type === "task_started") {
    console.log(`[agent:start] ${event.taskId} ${event.label}`);
    return;
  }
  if (event.type === "task_cached") {
    console.log(`[agent:cached] ${event.taskId} ${event.label}`);
    return;
  }
  if (event.type === "task_completed") {
    console.log(`[agent:done] ${event.taskId}`);
    return;
  }
  if (event.type === "artifact") {
    console.log(`[artifact] ${event.name} -> ${event.path}`);
    return;
  }
  if (event.type === "workflow_completed") {
    console.log(`[workflow:done] cacheHits=${event.cacheHits} cacheMisses=${event.cacheMisses}`);
  }
}

function usage(): string {
  return [
    "Usage:",
    "  agent-worfklow run <harness.js> [--adapter mock|codex|claude|ollama] [--model name] [--run-id id] [--runs-root dir] [--arg key=value] [--concurrency n] [--quiet] [--ui] [--port n]",
    "  agent-worfklow serve [--runs-root dir] [--port n]",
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

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
