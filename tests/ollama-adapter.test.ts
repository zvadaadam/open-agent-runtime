import assert from "node:assert/strict";
import test from "node:test";

import {
  mapOllamaUsage,
  normalizeOllamaBaseUrl,
  parseOllamaStructuredContent,
} from "@zvadaadam/agent-workflow-adapters";

test("normalizes Ollama base URLs", () => {
  assert.equal(normalizeOllamaBaseUrl("127.0.0.1:11434/"), "http://127.0.0.1:11434");
  assert.equal(normalizeOllamaBaseUrl("http://localhost:11434///"), "http://localhost:11434");
});

test("parses direct and embedded structured Ollama content", () => {
  assert.deepEqual(parseOllamaStructuredContent('{"ok":true,"items":[1,2]}'), {
    ok: true,
    items: [1, 2],
  });
  assert.deepEqual(parseOllamaStructuredContent('```json\n{"ok":true,"note":"kept {braces} inside string"}\n```'), {
    ok: true,
    note: "kept {braces} inside string",
  });
});

test("maps Ollama usage counters to runtime usage", () => {
  assert.deepEqual(
    mapOllamaUsage({
      prompt_eval_count: 12,
      eval_count: 34,
      total_duration: 1_600_000,
      load_duration: 200_000,
      prompt_eval_duration: 300_000,
      eval_duration: 1_100_000,
    }),
    {
      input_tokens: 12,
      output_tokens: 34,
      total_duration_ms: 2,
      load_duration_ms: 0,
      prompt_eval_duration_ms: 0,
      eval_duration_ms: 1,
    },
  );
});
