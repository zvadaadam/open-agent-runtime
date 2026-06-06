import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

import { CodexExecAdapter, MockAdapter, runWorkflow } from "@zvadaadam/agent-workflow";
import { collectWorkflowInsights } from "@zvadaadam/agent-workflow-server";
import { readJsonl } from "@zvadaadam/agent-workflow-runtime";
import type { TimedWorkflowEvent } from "@zvadaadam/agent-workflow-core";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");
const inputRunsRoot = path.join(projectRoot, ".agent-runtime/complex-smoke-inputs");
const reviewRunsRoot = path.join(projectRoot, ".agent-runtime/complex-smoke-runs");
const sentinel = "AGENT_RUNTIME_COMPLEX_SMOKE_OK";

await seedMockReplay();
await seedRealBaseline();
const report = await collectWorkflowInsights({ workspaceRoot: projectRoot });
const dataDir = path.join(projectRoot, ".agent-runtime/complex-smoke-data");
const dataPath = path.join(dataDir, "workflow-insights-data.json");
await mkdir(dataDir, { recursive: true });
await writeFile(dataPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

const review = await runWorkflow({
  harnessPath: path.join(distRoot, "examples/workflow-insights-review.workflow.js"),
  runsRoot: reviewRunsRoot,
  runId: "workflow-insights-review",
  adapter: new CodexExecAdapter({ timeoutMs: 180_000 }),
  args: {
    sitePath: "apps/console",
    dataPath: path.relative(projectRoot, dataPath),
    sentinel,
  },
  concurrency: 3,
});

const summary = JSON.parse(await readFile(review.summaryPath, "utf8")) as {
  adapter: { id: string };
  final: { ok: boolean; final: string; artifact: string };
};
const events = await readJsonl<TimedWorkflowEvent>(path.join(review.runDir, "events.jsonl"));
const data = JSON.parse(await readFile(dataPath, "utf8")) as {
  totals: { runs: number; cacheHits: number };
  adapters: Array<{ id: string }>;
};

assert.equal(summary.adapter.id, "codex-exec", "complex smoke must use the real Codex adapter");
assert.equal(summary.final.ok, true, "real review agents should verify the generated dashboard");
assert.match(summary.final.final, new RegExp(sentinel), "final result should include the complex smoke sentinel");
assert.ok(data.totals.runs >= 2, "insights data should include seeded mock and real runs");
assert.ok(data.totals.cacheHits > 0, "insights data should include mock replay cache hits");
assert.ok(data.adapters.some((adapter) => adapter.id === "mock"), "insights data should include mock adapter");
assert.ok(data.adapters.some((adapter) => adapter.id === "codex-exec"), "insights data should include Codex adapter");
assert.ok(
  events.filter((entry) => entry.event.type === "task_completed").length >= 3,
  "complex smoke should complete three real review workers",
);
assert.ok(
  events.some((entry) => entry.event.type === "adapter_raw_event" && entry.event.adapter === "codex-exec"),
  "complex smoke should capture raw Codex events",
);

console.log(`complex smoke ok: generated ${dataPath} and verified it with real Codex workers`);

async function seedMockReplay(): Promise<void> {
  const harnessPath = path.join(distRoot, "examples/security-audit.workflow.js");
  const options = {
    harnessPath,
    runsRoot: inputRunsRoot,
    runId: "mock-replay-baseline",
    adapter: new MockAdapter(),
    args: { topic: "Workflow usage dashboard" },
    concurrency: 3,
  };
  await runWorkflow(options);
  await runWorkflow(options);
}

async function seedRealBaseline(): Promise<void> {
  await runWorkflow({
    harnessPath: path.join(distRoot, "examples/real-agent-smoke.workflow.js"),
    runsRoot: inputRunsRoot,
    runId: "codex-real-baseline",
    adapter: new CodexExecAdapter({ timeoutMs: 180_000 }),
    args: { sentinel: "AGENT_RUNTIME_REAL_BASELINE_OK" },
    concurrency: 1,
  });
}
