import { rm, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

import { discoverRealAdapter, runWorkflow } from "@zvadaadam/agent-workflow";
import { readJsonl } from "@zvadaadam/agent-workflow-runtime";
import type { TimedWorkflowEvent } from "@zvadaadam/agent-workflow-core";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");
const harnessPath = path.join(distRoot, "examples/real-agent-smoke.workflow.js");
const runsRoot = path.join(projectRoot, ".agent-runtime/real-smoke-runs");
const runId = "real-smoke";
const runDir = path.join(runsRoot, runId);
const sentinel = "AGENT_RUNTIME_REAL_SMOKE_OK";

await rm(runsRoot, { recursive: true, force: true });

let adapter;
try {
  adapter = discoverRealAdapter();
} catch (error) {
  throw new Error(
    [
      "Real smoke cannot run because no authenticated real backend is usable.",
      error instanceof Error ? error.message : String(error),
      "Run `codex login` or set AGENT_RUNTIME_CODEX_BIN, then retry `node --run real-smoke`.",
    ].join(" "),
  );
}

const result = await runWorkflow({
  harnessPath,
  runsRoot,
  runId,
  adapter,
  args: { sentinel },
  concurrency: 1,
});

const summary = JSON.parse(await readFile(result.summaryPath, "utf8")) as {
  adapter: { id: string };
  final: { sentinel: string; finalText: string; matched: boolean; artifact: string };
};
const events = await readJsonl<TimedWorkflowEvent>(path.join(runDir, "events.jsonl"));

assert.notEqual(summary.adapter.id, "mock", "real smoke must not use the mock adapter");
assert.equal(summary.adapter.id, adapter.id, "summary should record the selected real adapter");
assert.equal(summary.final.sentinel, sentinel, "real smoke should preserve the sentinel");
assert.equal(summary.final.matched, true, "real backend final answer should match the sentinel");
assert.ok(
  events.some((entry) => entry.event.type === "adapter_raw_event" && entry.event.adapter === adapter.id),
  "real smoke should capture raw adapter events",
);
assert.ok(
  events.some((entry) => entry.event.type === "task_completed"),
  "real smoke should complete one worker task",
);

console.log(
  `real smoke ok: ${adapter.displayName} executed a harness worker and produced ${summary.final.finalText}`,
);
