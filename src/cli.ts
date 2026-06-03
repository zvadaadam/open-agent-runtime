#!/usr/bin/env node
import path from "node:path";

import { createAdapter, type AdapterName } from "./adapters.js";
import { runWorkflow } from "./runtime.js";
import type { TimedWorkflowEvent } from "./types.js";

interface CliOptions {
  command: "run";
  harnessPath: string;
  runId?: string;
  runsRoot?: string;
  cwd?: string;
  concurrency?: number;
  args: Record<string, string>;
  adapter: AdapterName;
  quiet: boolean;
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(argv);
  const runOptions = {
    harnessPath: path.resolve(options.harnessPath),
    args: options.args,
    adapter: createAdapter(options.adapter),
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(options.runId === undefined ? {} : { runId: options.runId }),
    ...(options.runsRoot === undefined ? {} : { runsRoot: options.runsRoot }),
    ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
    ...(options.quiet ? {} : { onEvent: printEvent }),
  };
  const result = await runWorkflow(runOptions);

  console.log(JSON.stringify(result, null, 2));
}

function parseArgs(argv: string[]): CliOptions {
  const [command, harnessPath, ...rest] = argv;
  if (command !== "run" || !harnessPath) {
    throw new Error(usage());
  }

  const options: CliOptions = {
    command,
    harnessPath,
    args: {},
    adapter: "mock",
    quiet: false,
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
    if (token === "--quiet") {
      options.quiet = true;
      continue;
    }

    throw new Error(`Unknown argument: ${token}\n${usage()}`);
  }

  return options;
}

function parseAdapter(value: string): AdapterName {
  if (value === "mock" || value === "codex" || value === "claude") {
    return value;
  }
  throw new Error(`Unsupported adapter '${value}'. Expected mock, codex, or claude.`);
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
    "  agent-runtime run <harness.js> [--adapter mock|codex|claude] [--run-id id] [--runs-root dir] [--arg key=value] [--concurrency n] [--quiet]",
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
