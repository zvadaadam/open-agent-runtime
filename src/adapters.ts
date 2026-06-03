import { ClaudeCodeAdapter, discoverClaudeExecutable } from "./claude-code-adapter.js";
import { CodexExecAdapter, discoverCodexExecutable } from "./codex-exec-adapter.js";
import { MockAdapter } from "./mock-adapter.js";
import type { AgentAdapter } from "./types.js";

export type AdapterName = "mock" | "codex" | "claude";

export function createAdapter(name: AdapterName): AgentAdapter {
  if (name === "mock") {
    return new MockAdapter();
  }
  if (name === "codex") {
    return new CodexExecAdapter();
  }
  if (name === "claude") {
    return new ClaudeCodeAdapter();
  }
  assertNever(name);
}

export function discoverRealAdapter(): AgentAdapter {
  try {
    discoverCodexExecutable();
    return new CodexExecAdapter();
  } catch (error) {
    try {
      discoverClaudeExecutable();
      return new ClaudeCodeAdapter();
    } catch (claudeError) {
      throw new Error(
        [
          "No real Agent Runtime backend is usable.",
          error instanceof Error ? error.message : String(error),
          claudeError instanceof Error ? claudeError.message : String(claudeError),
        ].join(" "),
      );
    }
  }
}

function assertNever(value: never): never {
  throw new Error(`Unsupported adapter: ${value}`);
}
