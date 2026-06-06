import type { AgentAdapter, AgentEvent, AgentRequest } from "@zvadaadam/agent-workflow-core";
import { shortHash } from "@zvadaadam/agent-workflow-core";

export class MockAdapter implements AgentAdapter {
  id = "mock";
  displayName = "Deterministic Mock Adapter";
  capabilities = {
    streaming: true,
    structuredOutput: true,
    resume: false,
    approvals: false,
    fileEdits: false,
    shell: false,
    worktreeIsolation: false,
    mcp: false,
    customTools: false,
  };

  async *start(request: AgentRequest): AsyncIterable<AgentEvent> {
    const digest = shortHash({
      prompt: request.prompt,
      label: request.label,
      schema: request.schema,
    });
    const finalText = `mock:${request.label}:${digest}`;
    const structured = request.schema ? synthesizeSchema(request.schema, digest) : undefined;
    const callId = `${request.taskId}-mock-tool`;

    yield {
      type: "text_delta",
      taskId: request.taskId,
      text: `Mock worker ${request.label} accepted ${digest}.`,
    };
    yield {
      type: "tool_call_started",
      taskId: request.taskId,
      tool: "mock_deterministic_work",
      callId,
      input: { digest },
    };
    yield {
      type: "tool_call_completed",
      taskId: request.taskId,
      callId,
      output: { ok: true },
    };
    yield {
      type: "task_completed",
      taskId: request.taskId,
      finalText,
      ...(structured === undefined ? {} : { structured }),
      usage: { mockTokens: estimateTokens(request.prompt) },
    };
  }
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function synthesizeSchema(schema: unknown, digest: string): unknown {
  if (!isRecord(schema)) {
    return { value: `mock-${digest}` };
  }

  if (schema.type === "object" && isRecord(schema.properties)) {
    const out: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(schema.properties)) {
      out[key] = synthesizeProperty(key, prop, digest);
    }
    return out;
  }

  return { value: `mock-${digest}` };
}

function synthesizeProperty(key: string, schema: unknown, digest: string): unknown {
  if (!isRecord(schema)) {
    return `mock-${key}-${digest}`;
  }

  if (schema.type === "array") {
    return [
      `${key}-alpha-${digest.slice(0, 4)}`,
      `${key}-beta-${digest.slice(4, 8)}`,
      `${key}-gamma-${digest.slice(8, 12)}`,
    ];
  }

  if (schema.type === "number" || schema.type === "integer") {
    return Number.parseInt(digest.slice(0, 4), 16);
  }

  if (schema.type === "boolean") {
    return Number.parseInt(digest.slice(0, 2), 16) % 2 === 0;
  }

  if (schema.type === "object") {
    return synthesizeSchema(schema, digest);
  }

  return `mock-${key}-${digest}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
