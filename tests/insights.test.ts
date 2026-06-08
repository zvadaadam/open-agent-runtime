import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { collectWorkflowInsights } from "@zvadaadam/agent-workflow-server";

test("collects workflow insight data from run artifacts", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-insights-"));
  const runDir = path.join(root, ".agent-runtime/runs/demo");
  await mkdir(runDir, { recursive: true });
  await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
    runId: "demo",
    harness: { name: "demo-harness" },
    adapter: { id: "mock" },
    final: { ok: true },
    cacheHits: 2,
    cacheMisses: 1,
  }));
  await writeFile(path.join(runDir, "events.jsonl"), [
    JSON.stringify({ seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "phase", name: "Plan" } }),
    JSON.stringify({ seq: 2, time: "2026-01-01T00:00:01.000Z", event: { type: "task_started", taskId: "agent-1", stepKey: "step-1", label: "demo-agent", promptHash: "hash-1" } }),
    JSON.stringify({ seq: 3, time: "2026-01-01T00:00:02.000Z", event: { type: "task_completed", taskId: "agent-1", finalText: "ok", usage: { mockTokens: 3 } } }),
  ].join("\n"));
  await writeFile(path.join(runDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);

  const report = await collectWorkflowInsights({ workspaceRoot: root });
  const run = report.runs[0];

  assert.equal(report.totals.runs, 1);
  assert.equal(report.adapters[0]?.id, "mock");
  assert.equal(report.totals.cacheHits, 2);
  assert.equal(run?.phaseMarkers[0]?.name, "Plan");
  assert.equal(run?.agents[0]?.label, "demo-agent");
  assert.equal(run?.agents[0]?.durationMs, 1000);
  assert.match(run?.debug.headline ?? "", /mock-backed workflow trace/);
  assert.ok(run?.debug.diagnostics.some((diagnostic) => diagnostic.title === "No artifacts emitted"));
  assert.ok(run?.debug.nextSteps.length);
  assert.equal(run?.product.kind, "generic");
  assert.match(run?.product.headline ?? "", /demo-harness completed on mock/);
});

test("running insight duration advances beyond the last recorded event", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-running-insights-"));
  const runDir = path.join(root, ".agent-runtime/runs/live");
  await mkdir(runDir, { recursive: true });

  const startedAt = new Date(Date.now() - 10_000).toISOString();
  const phaseAt = new Date(Date.now() - 9_000).toISOString();
  await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
    runId: "live",
    harness: { name: "live-harness" },
    adapter: { id: "mock" },
    status: "running",
    final: null,
  }));
  await writeFile(path.join(runDir, "events.jsonl"), [
    JSON.stringify({ seq: 1, time: startedAt, event: { type: "workflow_started", runId: "live", harness: { name: "live-harness" } } }),
    JSON.stringify({ seq: 2, time: phaseAt, event: { type: "phase", name: "Warmup" } }),
  ].join("\n"));
  await writeFile(path.join(runDir, "journal.jsonl"), "");

  const report = await collectWorkflowInsights({ workspaceRoot: root });
  const run = report.runs[0];

  assert.equal(run?.status, "running");
  assert.equal(run?.product.status, "running");
  assert.ok((run?.durationMs ?? 0) >= 9_000);
  assert.ok((run?.durationMs ?? 0) > 1_000);
});

test("autoresearch run data preserves decisions, artifacts, agents, and token totals", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-autoresearch-fixture-"));
  await createAutoresearchRunFixture(root, "autoresearch-claude-3loops");

  const report = await collectWorkflowInsights({ workspaceRoot: root });
  const run = report.runs.find((item) => item.runId === "autoresearch-claude-3loops");

  assert.ok(run, "selected autoresearch run must be present in generated data");
  assert.equal(run.runId, "autoresearch-claude-3loops");
  assert.equal(run.harness, "autoresearcher-loop");
  assert.equal(run.adapter, "claude-code");
  assert.equal(run.product.kind, "autoresearch");
  assert.equal(run.product.decisionCards.length, 3);
  assert.equal(run.product.decisionCards.filter((card) => card.status === "accepted").length, 2);
  assert.equal(run.product.decisionCards.filter((card) => card.status === "rejected").length, 1);
  assert.equal(run.artifactRefs.length, 5);
  assert.equal(run.artifacts, 5);
  assert.equal(run.agents.length, 7);
  assert.equal(run.rawAdapterEvents, 7);
  assert.equal(run.cacheHits, 0);
  assert.ok(run.totalTokens > 0, "selected run must include token totals");
});

test("insights report classifies real autoresearch separately from generic and replay runs", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-default-"));
  await createGenericRun(root, "token-heavy-generic");
  await createReplayRun(root, "cache-heavy-replay");
  await createAutoresearchRunFixture(root, "real-autoresearch");

  const report = await collectWorkflowInsights({ workspaceRoot: root });
  const research = report.runs.find((run) => run.runId === "real-autoresearch");
  const replay = report.runs.find((run) => run.runId === "cache-heavy-replay");

  assert.equal(report.totals.runs, 3);
  assert.equal(research?.product.kind, "autoresearch");
  assert.equal(replay?.adapter, "mock");
  assert.ok(report.totals.cacheHits >= 160);
});

async function createAutoresearchRunFixture(root: string, runId: string): Promise<void> {
  const runDir = path.join(root, ".agent-runtime/runs", runId);
  const artifactsDir = path.join(runDir, "artifacts");
  await mkdir(artifactsDir, { recursive: true });

  const artifactPaths = [
    path.join(artifactsDir, "0001-autoresearch-report.json"),
    path.join(artifactsDir, "0002-research-brief.json"),
    path.join(artifactsDir, "0003-round-1.json"),
    path.join(artifactsDir, "0004-round-2.json"),
    path.join(artifactsDir, "0005-round-3.json"),
  ];

  await writeFile(artifactPaths[0]!, JSON.stringify({
    program: { topic: "Workflow console product design" },
    baselineMetric: 3.2,
    finalMetric: 2.4,
    improvement: 0.8,
    acceptedRounds: 2,
    incumbent: {
      title: "Run console with product case file",
      proposal: "# Run console\nShow outcome, run trace, decision loop, and evidence in one workflow operations surface.",
    },
    rounds: [
      { round: 1, accepted: false, winner: { proposal: "# Raw telemetry table\nRender all events first and let users inspect rows manually.", metric: 3.4, delta: -0.2 } },
      { round: 2, accepted: true, winner: { proposal: "# Product case file\nLead with outcome and provenance before raw telemetry.", metric: 2.7, delta: 0.5 } },
      { round: 3, accepted: true, winner: { proposal: "# Operational run trace\nAdd a compact tree timeline for phases, agents, and artifacts.", metric: 2.4, delta: 0.3 } },
    ],
  }));
  for (const [index, artifactPath] of artifactPaths.slice(1).entries()) {
    await writeFile(artifactPath, JSON.stringify({ fixture: true, index: index + 2 }));
  }

  await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
    runId,
    harness: { name: "autoresearcher-loop" },
    adapter: { id: "claude-code" },
    status: "completed",
    final: { ok: true },
    cacheHits: 0,
    cacheMisses: 7,
  }));

  let seq = 0;
  const events: string[] = [];
  const push = (event: unknown, timeOffset: number) => {
    seq += 1;
    events.push(JSON.stringify({
      seq,
      time: `2026-01-01T00:00:${String(timeOffset).padStart(2, "0")}.000Z`,
      event,
    }));
  };

  push({ type: "phase", name: "Baseline" }, 0);
  push({ type: "artifact", name: "autoresearch-report", path: artifactPaths[0] }, 1);
  for (let index = 0; index < 7; index += 1) {
    const taskId = `agent-${index + 1}`;
    push({ type: "task_started", taskId, stepKey: `step-${index + 1}`, label: `research-agent-${index + 1}`, promptHash: `hash-${index + 1}` }, index + 2);
    push({ type: "adapter_raw_event", taskId, adapter: "claude-code", payload: { event: "message", index } }, index + 3);
    push({ type: "task_completed", taskId, finalText: `agent ${index + 1} complete`, usage: { input_tokens: 1_000 + index, output_tokens: 100 + index } }, index + 4);
  }
  push({ type: "phase", name: "Report" }, 12);
  for (const [index, artifactPath] of artifactPaths.slice(1).entries()) {
    push({ type: "artifact", name: `autoresearch-support-${index + 1}`, path: artifactPath }, index + 13);
  }
  push({ type: "workflow_completed", runId, final: { ok: true }, cacheHits: 0, cacheMisses: 7 }, 18);

  await writeFile(path.join(runDir, "events.jsonl"), `${events.join("\n")}\n`);
  await writeFile(path.join(runDir, "journal.jsonl"), Array.from({ length: 7 }, (_, index) => JSON.stringify({
    type: "agent_result",
    stepKey: `step-${index + 1}`,
    taskId: `agent-${index + 1}`,
    label: `research-agent-${index + 1}`,
    result: { returnValue: `agent ${index + 1} complete`, finalText: `agent ${index + 1} complete` },
  })).join("\n") + "\n");
}

async function createGenericRun(root: string, runId: string): Promise<void> {
  const runDir = path.join(root, ".agent-runtime/runs", runId);
  await mkdir(runDir, { recursive: true });
  await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
    runId,
    harness: { name: "product-visualization-implementation" },
    adapter: { id: "claude-code" },
    final: { ok: true },
    cacheHits: 0,
    cacheMisses: 1,
  }));
  await writeFile(path.join(runDir, "events.jsonl"), [
    JSON.stringify({ seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "phase", name: "Implement" } }),
    JSON.stringify({ seq: 2, time: "2026-01-01T00:00:01.000Z", event: { type: "task_started", taskId: "agent-1", stepKey: "step-1", label: "generic-agent", promptHash: "hash-1" } }),
    JSON.stringify({ seq: 3, time: "2026-01-01T00:00:02.000Z", event: { type: "adapter_raw_event", taskId: "agent-1", adapter: "claude-code", payload: { ok: true } } }),
    JSON.stringify({ seq: 4, time: "2026-01-01T00:00:03.000Z", event: { type: "task_completed", taskId: "agent-1", finalText: "expensive generic result", usage: { input_tokens: 9_000_000 } } }),
  ].join("\n"));
  await writeFile(path.join(runDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);
}

async function createReplayRun(root: string, runId: string): Promise<void> {
  const runDir = path.join(root, ".agent-runtime/runs", runId);
  const artifactsDir = path.join(runDir, "artifacts");
  await mkdir(artifactsDir, { recursive: true });
  await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
    runId,
    harness: { name: "mock-security-audit" },
    adapter: { id: "mock" },
    final: { ok: true },
    cacheHits: 160,
    cacheMisses: 1,
  }));
  const replayEvents = [
    JSON.stringify({ seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "phase", name: "Replay" } }),
  ];
  for (let index = 0; index < 160; index += 1) {
    replayEvents.push(JSON.stringify({
      seq: index + 2,
      time: "2026-01-01T00:00:01.000Z",
      event: { type: "task_cached", taskId: `agent-${index}`, stepKey: `step-${index}`, label: `cached-agent-${index}` },
    }));
  }
  await writeFile(path.join(runDir, "events.jsonl"), replayEvents.join("\n"));
  await writeFile(path.join(runDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);
}
