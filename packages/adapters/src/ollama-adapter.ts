import type { AgentAdapter, AgentEvent, AgentRequest } from "@zvadaadam/agent-workflow-core";

interface OllamaAdapterOptions {
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
}

interface OllamaDiscoveryOptions {
  baseUrl?: string;
  timeoutMs?: number;
}

interface OllamaChatResponse {
  model?: string;
  created_at?: string;
  message?: {
    role?: string;
    content?: string;
    thinking?: string;
    [key: string]: unknown;
  };
  done?: boolean;
  done_reason?: string;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
  [key: string]: unknown;
}

interface OllamaTagsResponse {
  models?: Array<{
    name?: string;
    model?: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

export class OllamaAdapter implements AgentAdapter {
  id = "ollama";
  displayName = "Ollama Local Model Adapter";
  capabilities = {
    streaming: false,
    structuredOutput: true,
    resume: false,
    approvals: false,
    fileEdits: false,
    shell: false,
    worktreeIsolation: false,
    mcp: false,
    customTools: false,
  };

  private readonly baseUrl: string;
  private readonly model: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: OllamaAdapterOptions = {}) {
    this.baseUrl = normalizeOllamaBaseUrl(
      options.baseUrl ?? process.env.AGENT_RUNTIME_OLLAMA_BASE_URL ?? process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434",
    );
    this.model = options.model ?? process.env.AGENT_RUNTIME_OLLAMA_MODEL ?? process.env.OLLAMA_MODEL;
    this.timeoutMs = options.timeoutMs ?? numberEnv("AGENT_RUNTIME_OLLAMA_TIMEOUT_MS") ?? 120_000;
  }

  async *start(request: AgentRequest): AsyncIterable<AgentEvent> {
    let model: string;
    try {
      model = request.model ?? this.model ?? await discoverDefaultOllamaModel({
        baseUrl: this.baseUrl,
        timeoutMs: this.timeoutMs,
      });
    } catch (error) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: error instanceof Error ? error.message : String(error),
      };
      return;
    }

    let response: OllamaChatResponse;
    try {
      response = await postOllamaChat(this.baseUrl, buildChatBody(model, request), this.timeoutMs);
    } catch (error) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: error instanceof Error ? error.message : String(error),
      };
      return;
    }

    yield { type: "adapter_raw_event", taskId: request.taskId, adapter: this.id, payload: response };

    const finalText = response.message?.content?.trim() ?? "";
    if (!finalText) {
      yield {
        type: "task_failed",
        taskId: request.taskId,
        error: "Ollama completed without message.content.",
      };
      return;
    }

    yield { type: "text_delta", taskId: request.taskId, text: finalText };

    if (request.schema) {
      let structured: unknown;
      try {
        structured = parseOllamaStructuredContent(finalText);
      } catch (error) {
        yield {
          type: "task_failed",
          taskId: request.taskId,
          error: `Ollama did not return parseable JSON for schema output: ${error instanceof Error ? error.message : String(error)}`,
        };
        return;
      }

      yield {
        type: "task_completed",
        taskId: request.taskId,
        finalText,
        structured,
        usage: mapOllamaUsage(response),
      };
      return;
    }

    yield {
      type: "task_completed",
      taskId: request.taskId,
      finalText,
      usage: mapOllamaUsage(response),
    };
  }
}

export async function discoverOllamaModels(options: OllamaDiscoveryOptions = {}): Promise<string[]> {
  const baseUrl = normalizeOllamaBaseUrl(
    options.baseUrl ?? process.env.AGENT_RUNTIME_OLLAMA_BASE_URL ?? process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434",
  );
  const response = await requestJson<OllamaTagsResponse>(`${baseUrl}/api/tags`, {
    method: "GET",
    timeoutMs: options.timeoutMs ?? numberEnv("AGENT_RUNTIME_OLLAMA_TIMEOUT_MS") ?? 20_000,
  });

  return (response.models ?? [])
    .map((model) => model.name ?? model.model)
    .filter((model): model is string => typeof model === "string" && model.length > 0);
}

export async function discoverDefaultOllamaModel(options: OllamaDiscoveryOptions = {}): Promise<string> {
  const models = await discoverOllamaModels(options);
  const first = models[0];
  if (!first) {
    throw new Error("No Ollama models found. Run `ollama pull <model>` or pass `--model <name>`.");
  }
  return first;
}

export function normalizeOllamaBaseUrl(value: string): string {
  const trimmed = value.trim();
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withProtocol.replace(/\/+$/, "");
}

export function parseOllamaStructuredContent(content: string): unknown {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const extracted = extractFirstJsonValue(trimmed);
    if (!extracted) {
      throw new Error("response did not contain a JSON object or array");
    }
    return JSON.parse(extracted) as unknown;
  }
}

export function mapOllamaUsage(response: OllamaChatResponse): Record<string, number> {
  return {
    input_tokens: numberValue(response.prompt_eval_count),
    output_tokens: numberValue(response.eval_count),
    total_duration_ms: Math.round(numberValue(response.total_duration) / 1_000_000),
    load_duration_ms: Math.round(numberValue(response.load_duration) / 1_000_000),
    prompt_eval_duration_ms: Math.round(numberValue(response.prompt_eval_duration) / 1_000_000),
    eval_duration_ms: Math.round(numberValue(response.eval_duration) / 1_000_000),
  };
}

function buildChatBody(model: string, request: AgentRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    stream: false,
    messages: buildMessages(request),
  };

  if (request.schema) {
    body.format = "json";
  }

  return body;
}

function buildMessages(request: AgentRequest): Array<{ role: "system" | "user"; content: string }> {
  const lines = [
    "You are a worker agent called by Open Agent Workflow.",
    "Return only the requested final answer. Do not edit files or claim to use tools.",
    "Keep the answer concise and directly usable by the parent workflow.",
    `Task label: ${request.label}`,
  ];

  if (request.role) {
    lines.push(`Role: ${request.role}`);
  }

  if (request.schema) {
    lines.push(
      "The parent workflow expects structured output.",
      "Return only valid JSON. Do not wrap it in Markdown. Do not include commentary outside the JSON value.",
      `JSON schema: ${JSON.stringify(request.schema)}`,
    );
  }

  return [
    { role: "system", content: lines.join("\n") },
    { role: "user", content: request.prompt },
  ];
}

async function postOllamaChat(baseUrl: string, body: Record<string, unknown>, timeoutMs: number): Promise<OllamaChatResponse> {
  return requestJson<OllamaChatResponse>(`${baseUrl}/api/chat`, {
    method: "POST",
    timeoutMs,
    body,
  });
}

async function requestJson<T>(url: string, options: {
  method: "GET" | "POST";
  timeoutMs: number;
  body?: Record<string, unknown>;
}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const init: RequestInit = {
      method: options.method,
      signal: controller.signal,
    };
    if (options.body) {
      init.headers = { "content-type": "application/json" };
      init.body = JSON.stringify(options.body);
    }
    const response = await fetch(url, init);
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Ollama request failed with HTTP ${response.status}: ${text}`);
    }
    const parsed = JSON.parse(text) as unknown;
    if (!isRecord(parsed)) {
      throw new Error("Ollama returned non-object JSON.");
    }
    return parsed as T;
  } catch (error) {
    if (isAbortError(error)) {
      throw new Error(`Ollama request timed out after ${options.timeoutMs}ms.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function extractFirstJsonValue(text: string): string | undefined {
  for (let start = 0; start < text.length; start += 1) {
    const first = text[start];
    if (first !== "{" && first !== "[") {
      continue;
    }

    const stack: string[] = [];
    let inString = false;
    let escaped = false;

    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (!char) {
        continue;
      }

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === "\"") {
          inString = false;
        }
        continue;
      }

      if (char === "\"") {
        inString = true;
        continue;
      }
      if (char === "{") {
        stack.push("}");
        continue;
      }
      if (char === "[") {
        stack.push("]");
        continue;
      }

      const expected = stack.at(-1);
      if (char === expected) {
        stack.pop();
        if (stack.length === 0) {
          return text.slice(start, index + 1);
        }
      }
    }
  }

  return undefined;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
