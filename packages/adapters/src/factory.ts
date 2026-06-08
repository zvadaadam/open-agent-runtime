import { ClaudeCodeAdapter, discoverClaudeExecutable } from "./claude-code-adapter.js";
import { CodexExecAdapter, discoverCodexExecutable } from "./codex-exec-adapter.js";
import { MockAdapter } from "./mock-adapter.js";
import { OllamaAdapter } from "./ollama-adapter.js";
import type { AgentAdapter } from "@zvadaadam/agent-workflow-core";

export type AdapterName = "mock" | "codex" | "claude" | "ollama";

export function createAdapter(name: AdapterName, options: { model?: string; effort?: string } = {}): AgentAdapter {
  const modelOptions = options.model === undefined ? {} : { model: options.model };
  if (name === "mock") {
    return new MockAdapter();
  }
  if (name === "codex") {
    return new CodexExecAdapter(modelOptions);
  }
  if (name === "claude") {
    return new ClaudeCodeAdapter({
      ...modelOptions,
      ...(options.effort === undefined ? {} : { effort: options.effort }),
    });
  }
  if (name === "ollama") {
    return new OllamaAdapter(modelOptions);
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
          "No real Open Agent Workflow backend is usable.",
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
