import assert from "node:assert/strict";
import { readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MockAdapter, runWorkflow } from "@zvadaadam/agent-workflow";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");
const harnessPath = path.join(distRoot, "examples/autoresearcher.workflow.js");
const runsRoot = path.join(projectRoot, ".agent-runtime/autoresearch-runs");
const runId = "autoresearch-demo";
const runDir = path.join(runsRoot, runId);

await rm(runsRoot, { recursive: true, force: true });

const options = {
  harnessPath,
  runsRoot,
  runId,
  adapter: new MockAdapter(),
  args: {
    topic: "Open Agent Workflow workflow orchestration",
    iterations: "2",
    population: "2",
    baselineMetric: "2.5000",
    minDelta: "0.001",
  },
  concurrency: 2,
};

const first = await runWorkflow(options);
assert.ok(first.cacheMisses > 0, "first autoresearch run should execute workers");
assert.equal(first.cacheHits, 0, "first autoresearch run should not use cache");

const firstSummary = JSON.parse(await readFile(first.summaryPath, "utf8")) as {
  final: { totalCandidates: number; acceptedRounds: number; artifact: string };
};
assert.equal(firstSummary.final.totalCandidates, 4, "autoresearch smoke should evaluate four candidates");
assert.ok(firstSummary.final.acceptedRounds >= 0, "autoresearch final should include accepted round count");

const second = await runWorkflow(options);
assert.equal(second.cacheMisses, 0, "second autoresearch run should replay cached agent calls");
assert.equal(second.cacheHits, first.cacheMisses, "second autoresearch run should hit every cached worker");

const artifacts = await readdir(path.join(runDir, "artifacts"));
assert.ok(artifacts.some((file) => file.includes("autoresearch-program")), "program artifact should exist");
assert.ok(artifacts.some((file) => file.includes("autoresearch-round-1")), "round artifact should exist");
assert.ok(artifacts.some((file) => file.includes("autoresearch-report")), "final report artifact should exist");

console.log(`autoresearch smoke ok: ${runId} evaluated ${firstSummary.final.totalCandidates} candidates and replayed ${second.cacheHits} cached workers`);
