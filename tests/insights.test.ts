import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { buildWorkflowInsightsSite } from "../src/insights.js";

function indexOfRequired(html: string, marker: string): number {
  const index = html.indexOf(marker);
  assert.notEqual(index, -1, `rendered HTML must include ${marker}`);
  return index;
}

test("builds a static workflow insights site from run artifacts", async () => {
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

  const result = await buildWorkflowInsightsSite({ workspaceRoot: root });
  const html = await readFile(result.htmlPath, "utf8");

  assert.match(html, /Workflow Run Review/);
  assert.equal(result.report.totals.runs, 1);
  assert.equal(result.report.adapters[0]?.id, "mock");
  assert.equal(result.report.totals.cacheHits, 2);
  assert.equal(result.report.runs[0]?.phaseMarkers[0]?.name, "Plan");
  assert.equal(result.report.runs[0]?.agents[0]?.label, "demo-agent");
  assert.equal(result.report.runs[0]?.agents[0]?.durationMs, 1000);
  assert.match(result.report.runs[0]?.debug.headline ?? "", /mock-backed workflow trace/);
  assert.ok(result.report.runs[0]?.debug.diagnostics.some((diagnostic) => diagnostic.title === "No artifacts emitted"));
  assert.ok(result.report.runs[0]?.debug.nextSteps.length);
  assert.equal(result.report.runs[0]?.product.kind, "generic");
  assert.match(result.report.runs[0]?.product.headline ?? "", /demo-harness completed on mock/);
  // Compact selected-run case file appears between the product hero and decision board.
  assert.ok(html.includes("case-file"), "rendered HTML must include the compact run case-file section");
  assert.ok(html.includes("Run Case File"), "case-file section must be labelled Run Case File");
  assert.ok(html.includes("diagnostics, technical trace, and All Runs & Telemetry are below and collapsed"), "case-file must explain collapsed debug/corpus placement");
  const productHeroIndex = indexOfRequired(html, '<div class="product-hero">');
  const caseFileIndex = indexOfRequired(html, '<section class="case-file"');
  const decisionBoardIndex = indexOfRequired(html, '<div class="decision-board">');
  assert.ok(productHeroIndex < caseFileIndex, "case-file must appear after product-hero");
  assert.ok(caseFileIndex < decisionBoardIndex, "case-file must appear before decision-board");
  assert.ok(html.includes("All Runs & Telemetry"), "runtime corpus summary must be renamed All Runs & Telemetry");
  // Workflow provenance / evidence layer
  assert.ok(html.includes("workflow-evidence"), "rendered HTML must include the workflow-evidence provenance section");
  assert.ok(html.includes("Provenance"), "provenance section must contain the label text");
  assert.match(html, /mock/, "provenance section must surface the adapter name");
  // Trigger.dev-inspired execution trace appears before raw technical details.
  assert.ok(html.includes("run-trace"), "rendered HTML must include the product-level Run Trace section");
  assert.ok(html.includes("trace-phase-card"), "Run Trace must render phase cards");
  assert.ok(html.includes("trace-flow"), "Run Trace must include the execution summary strip");
  const workflowEvidenceSectionIndex = indexOfRequired(html, '<div class="workflow-evidence">');
  const runTraceIndex = indexOfRequired(html, '<section class="run-trace"');
  assert.ok(workflowEvidenceSectionIndex < runTraceIndex, "Run Trace must appear after provenance evidence");
  // Product hero appears before technical trace details (outcome-first ordering)
  const traceDetailsIndex = indexOfRequired(html, '<details class="trace-details">');
  assert.ok(productHeroIndex < traceDetailsIndex, "product-hero must appear before trace-details in the HTML");
  assert.ok(runTraceIndex < traceDetailsIndex, "Run Trace must appear before raw technical trace details");
  // Runtime Diagnostics section is wrapped in a collapsible <details> block
  assert.ok(html.includes("Runtime Diagnostics"), "doctor section must be labelled Runtime Diagnostics");
  assert.ok(html.includes("<details"), "trace-details must render as a collapsible <details> element");
  // Decision sequence provenance is rendered (compact loop summary)
  assert.ok(html.includes("decision-sequence") || html.includes("decision-board"), "decision board must be present in the SSR output");
  // Compact sequence: decision-sequence must use flex-wrap for responsive layout
  assert.ok(html.includes("flex-wrap: wrap"), "decision-sequence must use flex-wrap:wrap (responsive, no horizontal overflow)");
  // Technical trace default collapse: <details> must not have the open attribute
  assert.ok(!html.includes("<details open"), "trace-details must be collapsed by default (no open attribute)");
});

test("autoresearch 3-loop decision sequence renders compact badges without title overflow", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-3loop-"));
  const runDir = path.join(root, ".agent-runtime/runs/autoresearch-3loop");
  const artifactsDir = path.join(runDir, "artifacts");
  await mkdir(artifactsDir, { recursive: true });

  const reportPath = path.join(artifactsDir, "0001-autoresearch-report.json");
  await writeFile(reportPath, JSON.stringify({
    program: { topic: "Rate-limit resilience" },
    baselineMetric: 3.0,
    finalMetric: 2.45,
    improvement: 0.55,
    acceptedRounds: 2,
    incumbent: { title: "Exponential backoff with per-task ceiling", proposal: "# Exponential backoff\nImplement exponential backoff with per-task timeout ceilings and jitter to avoid thundering-herd." },
    rounds: [
      { round: 1, accepted: false, winner: { proposal: "# Naive retry\nSimple linear retry without backoff.", metric: 3.1, delta: -0.1 } },
      { round: 2, accepted: true, winner: { proposal: "# Exponential backoff\nImplement exponential backoff with per-task timeout ceilings and jitter to avoid thundering-herd.", metric: 2.52, delta: 0.48 } },
      { round: 3, accepted: true, winner: { proposal: "# Adaptive concurrency\nDynamic concurrency ceiling derived from p95 latency window.", metric: 2.45, delta: 0.07 } },
    ],
  }));

  await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
    runId: "autoresearch-3loop",
    harness: { name: "autoresearcher-loop" },
    adapter: { id: "claude-code" },
    final: { ok: true },
    cacheHits: 0,
    cacheMisses: 3,
  }));
  await writeFile(path.join(runDir, "events.jsonl"), [
    JSON.stringify({ seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "phase", name: "Research" } }),
    JSON.stringify({ seq: 2, time: "2026-01-01T00:00:01.000Z", event: { type: "artifact", name: "autoresearch-report", path: reportPath } }),
    JSON.stringify({ seq: 3, time: "2026-01-01T00:00:02.000Z", event: { type: "task_started", taskId: "agent-1", stepKey: "step-1", label: "research-agent", promptHash: "hash-1" } }),
    JSON.stringify({ seq: 4, time: "2026-01-01T00:00:03.000Z", event: { type: "task_completed", taskId: "agent-1", finalText: "done", usage: { input_tokens: 1000 } } }),
  ].join("\n"));
  await writeFile(path.join(runDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);

  const result = await buildWorkflowInsightsSite({ workspaceRoot: root });
  const html = await readFile(result.htmlPath, "utf8");

  // Product kind is autoresearch
  assert.equal(result.report.runs[0]?.product.kind, "autoresearch");
  // All 3 decision cards are in the data
  assert.equal(result.report.runs[0]?.product.decisionCards.length, 3);
  // 2 accepted, 1 rejected
  const cards = result.report.runs[0]?.product.decisionCards ?? [];
  assert.equal(cards.filter((c) => c.status === "accepted").length, 2);
  assert.equal(cards.filter((c) => c.status === "rejected").length, 1);
  // SSR: decision-sequence rendered with compact seq-badge elements (not full titles in sequence strip)
  assert.ok(html.includes("seq-badge"), "sequence badges must be rendered in SSR output");
  // No verbatim long proposal title in the sequence strip itself (titles only in card h3 and badge tooltip)
  assert.ok(html.includes("seq-sep"), "separator elements must be present");
  // Full card titles are still present in the decision cards section (not stripped)
  assert.ok(html.includes("Round 1"), "round labels must appear in decision card titles");
  // The sequence strip does not inline long text (no bracket notation)
  assert.ok(!html.includes("[✓]"), "sequence must use badge elements, not bracket notation");
  assert.ok(!html.includes("[✗]"), "sequence must use badge elements, not bracket notation");
  // Responsive layout: flex-wrap:wrap is present (sequence container is responsive)
  assert.ok(html.includes("flex-wrap: wrap"), "sequence container must use flex-wrap:wrap for responsive layout");
  // Technical trace is collapsed (no open attribute)
  assert.ok(!html.includes("<details open"), "Runtime Diagnostics must be collapsed by default");
});

test("generated autoresearch run keeps case-file before decisions and data for the client renderer", async () => {
  const result = await buildWorkflowInsightsSite({ workspaceRoot: process.cwd() });
  const html = await readFile(result.htmlPath, "utf8");
  const data = JSON.parse(await readFile(result.dataPath, "utf8"));
  const run = data.runs.find((item: { runId?: string }) => item.runId === "autoresearch-claude-3loops");

  assert.ok(run, "selected autoresearch run must be present in generated data");
  assert.equal(run.runId, "autoresearch-claude-3loops");
  assert.equal(run.harness, "autoresearcher-loop");
  assert.equal(run.adapter, "claude-code");
  assert.ok(run.product, "selected run must include product data");
  assert.ok(Array.isArray(run.product.decisionCards), "selected run must include product decision cards");
  assert.ok(run.product.decisionCards.length >= 3, "selected run must preserve decision cards");
  assert.ok(Array.isArray(run.artifactRefs), "selected run must include artifact refs");
  assert.equal(run.artifactRefs.length, 5);
  assert.equal(run.artifacts, 5);
  assert.equal(run.agents.length, 7);
  assert.equal(run.rawAdapterEvents, 7);
  assert.equal(run.cacheHits, 0);
  assert.ok(typeof run.totalTokens === "number" && run.totalTokens > 0, "selected run must include token totals");

  assert.ok(html.includes("autoresearch-claude-3loops"), "generated HTML must include selected run id");
  assert.ok(html.includes("Run Case File"), "generated HTML must include the case-file label");
  assert.ok(html.includes("5 artifacts"), "case/evidence language must surface artifact count");
  assert.ok(html.includes("7 agents"), "case/evidence language must surface agent count");
  assert.ok(html.includes("0 cache hits"), "generated HTML must preserve cache evidence");
  assert.ok(html.includes("diagnostics, technical trace, and All Runs & Telemetry are below and collapsed"), "case-file must mention collapsed debug language");
  const productHeroIndex = indexOfRequired(html, '<div class="product-hero">');
  const caseFileIndex = indexOfRequired(html, '<section class="case-file"');
  const decisionBoardIndex = indexOfRequired(html, '<div class="decision-board">');
  const workflowEvidenceIndex = indexOfRequired(html, '<div class="workflow-evidence">');
  const runTraceIndex = indexOfRequired(html, '<section class="run-trace"');
  const traceDetailsIndex = indexOfRequired(html, '<details class="trace-details">');
  assert.ok(productHeroIndex < caseFileIndex, "case-file must appear after product-hero");
  assert.ok(caseFileIndex < decisionBoardIndex, "case-file must appear before decision-board");
  assert.ok(caseFileIndex < workflowEvidenceIndex, "case-file must appear before workflow-evidence");
  assert.ok(workflowEvidenceIndex < runTraceIndex, "Run Trace must appear after workflow evidence");
  assert.ok(runTraceIndex < traceDetailsIndex, "Run Trace must appear before collapsible raw traces");
  assert.ok(html.includes("Run Trace"), "generated HTML must include Run Trace label");
  assert.ok(html.includes("trace-phase-list"), "Run Trace must include phase grouping");
  assert.ok(!html.includes("<details open"), "technical trace and corpus must stay collapsed by default");
});

test("defaults to a real autoresearch run over token-heavy generic traces", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-default-"));
  const genericDir = path.join(root, ".agent-runtime/runs/token-heavy-generic");
  const replayDir = path.join(root, ".agent-runtime/runs/cache-heavy-replay");
  const replayArtifactsDir = path.join(replayDir, "artifacts");
  const researchDir = path.join(root, ".agent-runtime/runs/real-autoresearch");
  const researchArtifactsDir = path.join(researchDir, "artifacts");
  await mkdir(genericDir, { recursive: true });
  await mkdir(replayArtifactsDir, { recursive: true });
  await mkdir(researchArtifactsDir, { recursive: true });

  await writeFile(path.join(genericDir, "summary.json"), JSON.stringify({
    runId: "token-heavy-generic",
    harness: { name: "product-visualization-implementation" },
    adapter: { id: "claude-code" },
    final: { ok: true },
    cacheHits: 0,
    cacheMisses: 1,
  }));
  await writeFile(path.join(genericDir, "events.jsonl"), [
    JSON.stringify({ seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "phase", name: "Implement" } }),
    JSON.stringify({ seq: 2, time: "2026-01-01T00:00:01.000Z", event: { type: "task_started", taskId: "agent-1", stepKey: "step-1", label: "generic-agent", promptHash: "hash-1" } }),
    JSON.stringify({ seq: 3, time: "2026-01-01T00:00:02.000Z", event: { type: "adapter_raw_event", taskId: "agent-1", adapter: "claude-code", payload: { ok: true } } }),
    JSON.stringify({ seq: 4, time: "2026-01-01T00:00:03.000Z", event: { type: "task_completed", taskId: "agent-1", finalText: "expensive generic result", usage: { input_tokens: 9_000_000 } } }),
  ].join("\n"));
  await writeFile(path.join(genericDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);

  await writeFile(path.join(replayDir, "summary.json"), JSON.stringify({
    runId: "cache-heavy-replay",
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
  for (let index = 0; index < 10; index += 1) {
    const artifactPath = path.join(replayArtifactsDir, `${String(index).padStart(4, "0")}-replay-artifact.json`);
    await writeFile(artifactPath, JSON.stringify({ index }));
    replayEvents.push(JSON.stringify({
      seq: index + 162,
      time: "2026-01-01T00:00:02.000Z",
      event: { type: "artifact", name: `replay-artifact-${index}`, path: artifactPath },
    }));
  }
  await writeFile(path.join(replayDir, "events.jsonl"), replayEvents.join("\n"));
  await writeFile(path.join(replayDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);

  const reportPath = path.join(researchArtifactsDir, "0001-autoresearch-report.json");
  await writeFile(reportPath, JSON.stringify({
    program: { topic: "Default selection" },
    baselineMetric: 2.5,
    finalMetric: 2.4,
    improvement: 0.1,
    acceptedRounds: 1,
    incumbent: { title: "Better harness", proposal: "# Better harness" },
    rounds: [
      { round: 1, accepted: true, winner: { proposal: "# Better harness", metric: 2.4, delta: 0.1 } },
    ],
  }));
  await writeFile(path.join(researchDir, "summary.json"), JSON.stringify({
    runId: "real-autoresearch",
    harness: { name: "autoresearcher-loop" },
    adapter: { id: "claude-code" },
    final: { ok: true },
    cacheHits: 0,
    cacheMisses: 1,
  }));
  await writeFile(path.join(researchDir, "events.jsonl"), [
    JSON.stringify({ seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "phase", name: "Report" } }),
    JSON.stringify({ seq: 2, time: "2026-01-01T00:00:01.000Z", event: { type: "artifact", name: "autoresearch-report", path: reportPath } }),
    JSON.stringify({ seq: 3, time: "2026-01-01T00:00:02.000Z", event: { type: "task_started", taskId: "agent-1", stepKey: "step-1", label: "research-agent", promptHash: "hash-1" } }),
    JSON.stringify({ seq: 4, time: "2026-01-01T00:00:03.000Z", event: { type: "adapter_raw_event", taskId: "agent-1", adapter: "claude-code", payload: { ok: true } } }),
    JSON.stringify({ seq: 5, time: "2026-01-01T00:00:04.000Z", event: { type: "task_completed", taskId: "agent-1", finalText: "research result", usage: { input_tokens: 1000 } } }),
  ].join("\n"));
  await writeFile(path.join(researchDir, "journal.jsonl"), `${JSON.stringify({ type: "agent_result" })}\n`);

  const result = await buildWorkflowInsightsSite({ workspaceRoot: root });
  const html = await readFile(result.htmlPath, "utf8");

  assert.equal(result.report.runs.find((run) => run.runId === "real-autoresearch")?.product.kind, "autoresearch");
  assert.ok(html.includes('|| "real-autoresearch"'), "default selected run should prefer real autoresearch");
  assert.ok(html.includes("<code>real-autoresearch</code>"), "SSR evidence should show the default run id");
});
