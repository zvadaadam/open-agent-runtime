import assert from "node:assert/strict";
import { rm, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { discoverDefaultOllamaModel, OllamaAdapter, runWorkflow } from "@zvadaadam/agent-workflow";
import { readJsonl } from "@zvadaadam/agent-workflow-runtime";
import type { TimedWorkflowEvent } from "@zvadaadam/agent-workflow-core";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");
const harnessPath = path.join(distRoot, "examples/local-model-direct.workflow.js");
const runsRoot = path.join(projectRoot, ".agent-runtime/ollama-smoke-runs");
const runId = "ollama-smoke";
const runDir = path.join(runsRoot, runId);
const sentinel = "LOCAL_AGENT_RUNTIME_OK";

await rm(runsRoot, { recursive: true, force: true });

const model = process.env.AGENT_RUNTIME_OLLAMA_MODEL ?? process.env.OLLAMA_MODEL ?? await discoverDefaultOllamaModel();
const adapter = new OllamaAdapter({ model });

const result = await runWorkflow({
  harnessPath,
  runsRoot,
  runId,
  adapter,
  args: {
    topic: "direct local model workflow runs",
    sentinel,
  },
  concurrency: 1,
});

const summary = JSON.parse(await readFile(result.summaryPath, "utf8")) as {
  adapter: { id: string };
  final: {
    sentinel: string;
    answer: string;
    structured: { sentinel: string; summary: string; ready: boolean };
    matched: boolean;
  };
};
const events = await readJsonl<TimedWorkflowEvent>(path.join(runDir, "events.jsonl"));

assert.equal(summary.adapter.id, "ollama", "local smoke must use the Ollama adapter");
assert.equal(summary.final.sentinel, sentinel, "local smoke should preserve the sentinel");
assert.equal(summary.final.structured.sentinel, sentinel, "structured local worker should return the sentinel");
assert.equal(summary.final.structured.ready, true, "structured local worker should report readiness");
assert.equal(summary.final.matched, true, "local smoke final answer should match the sentinel checks");
assert.ok(
  events.some((entry) => entry.event.type === "adapter_raw_event" && entry.event.adapter === "ollama"),
  "local smoke should capture raw Ollama response events",
);
assert.ok(
  events.filter((entry) => entry.event.type === "task_completed").length >= 2,
  "local smoke should complete both local worker tasks",
);

console.log(`ollama smoke ok: ${model} completed direct local workflow run ${runId}`);
