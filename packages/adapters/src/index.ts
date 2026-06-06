export { ClaudeCodeAdapter, discoverClaudeExecutable } from "./claude-code-adapter.js";
export { CodexExecAdapter, discoverCodexExecutable, mapCodexEvent } from "./codex-exec-adapter.js";
export { createAdapter, discoverRealAdapter } from "./factory.js";
export type { AdapterName } from "./factory.js";
export { MockAdapter } from "./mock-adapter.js";
export {
  discoverDefaultOllamaModel,
  discoverOllamaModels,
  mapOllamaUsage,
  normalizeOllamaBaseUrl,
  OllamaAdapter,
  parseOllamaStructuredContent,
} from "./ollama-adapter.js";
