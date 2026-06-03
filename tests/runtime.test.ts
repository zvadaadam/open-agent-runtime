import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

import { MockAdapter, runWorkflow } from "../src/index.js";
import { readJsonl } from "../src/store.js";
import type { TimedWorkflowEvent } from "../src/types.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const harnessPath = path.join(projectRoot, "examples/security-audit.workflow.js");

test("runtime executes a harness and writes events, journal, artifacts, and summary", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-test-"));
  const result = await runWorkflow({
    harnessPath,
    runsRoot,
    runId: "audit",
    adapter: new MockAdapter(),
    args: { topic: "Replay" },
    concurrency: 3,
  });

  assert.equal(result.runId, "audit");
  assert.equal(result.cacheHits, 0);
  assert.ok(result.cacheMisses > 0);
  assert.equal(typeof result.final, "object");

  const events = await readJsonl<TimedWorkflowEvent>(path.join(result.runDir, "events.jsonl"));
  assert.ok(events.some((entry) => entry.event.type === "phase" && entry.event.name === "Discover"));
  assert.ok(events.some((entry) => entry.event.type === "task_started"));
  assert.ok(events.some((entry) => entry.event.type === "artifact"));

  const journal = await readJsonl<unknown>(path.join(result.runDir, "journal.jsonl"));
  assert.ok(journal.some((entry) => isJournalResult(entry)));

  const summary = JSON.parse(await readFile(result.summaryPath, "utf8")) as { cacheMisses: number; final: unknown };
  assert.equal(summary.cacheMisses, result.cacheMisses);
  assert.equal(typeof summary.final, "object");
});

test("runtime reuses cached agent results on an unchanged rerun", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-replay-"));
  const first = await runWorkflow({
    harnessPath,
    runsRoot,
    runId: "audit",
    adapter: new MockAdapter(),
    args: { topic: "Replay" },
  });
  const second = await runWorkflow({
    harnessPath,
    runsRoot,
    runId: "audit",
    adapter: new MockAdapter(),
    args: { topic: "Replay" },
  });

  assert.ok(first.cacheMisses > 0);
  assert.equal(second.cacheMisses, 0);
  assert.equal(second.cacheHits, first.cacheMisses);

  const events = await readJsonl<TimedWorkflowEvent>(path.join(second.runDir, "events.jsonl"));
  const cachedEvents = events.filter((entry) => entry.event.type === "task_cached");
  assert.equal(cachedEvents.length, first.cacheMisses);
});

function isJournalResult(value: unknown): boolean {
  return value !== null && typeof value === "object" && "type" in value && value.type === "agent_result";
}
