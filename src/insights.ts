import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { diagnoseRun, type WorkflowRunDebug } from "./diagnostics.js";
import { readJsonl } from "./store.js";
import type { TimedWorkflowEvent, WorkflowEvent } from "./types.js";

export interface WorkflowInsightsOptions {
  workspaceRoot: string;
  runtimeRoot?: string;
  outputDir?: string;
}

export interface WorkflowInsightsReport {
  generatedAt: string;
  totals: {
    runs: number;
    adapters: number;
    events: number;
    journalEntries: number;
    agentStarts: number;
    agentCompletions: number;
    cachedAgents: number;
    cacheHits: number;
    cacheMisses: number;
    artifacts: number;
    totalTokens: number;
    totalDurationMs: number;
  };
  adapters: Array<{ id: string; runs: number; completions: number; tokens: number }>;
  runs: WorkflowRunInsight[];
  recommendations: string[];
}

export type WorkflowEventKind =
  | "workflow"
  | "phase"
  | "log"
  | "agent_start"
  | "agent_done"
  | "agent_cached"
  | "tool"
  | "adapter"
  | "artifact"
  | "file"
  | "failure";

export interface WorkflowEventMarker {
  seq: number;
  time: string;
  kind: WorkflowEventKind;
  label: string;
  lane: string;
  taskId: string | null;
  invocation: number;
}

export interface WorkflowPhaseMarker {
  name: string;
  seq: number;
  time: string;
  invocation: number;
}

export interface WorkflowAgentSpan {
  laneId: string;
  taskId: string;
  label: string;
  invocation: number;
  status: "completed" | "failed" | "cached" | "running";
  startSeq: number;
  endSeq: number;
  startTime: string;
  endTime: string;
  durationMs: number;
  toolCalls: number;
  rawEvents: number;
  rawText: number;
  filesChanged: number;
  tokens: number;
  finalPreview: string;
}

export interface WorkflowEventCount {
  kind: WorkflowEventKind;
  count: number;
}

export interface WorkflowProductMetric {
  label: string;
  value: string;
  hint: string;
  tone: "neutral" | "good" | "warn" | "bad";
}

export interface WorkflowProductCard {
  title: string;
  status: "accepted" | "rejected" | "neutral" | "failed";
  metric: string;
  detail: string;
}

export interface WorkflowProductView {
  kind: "autoresearch" | "review" | "generic";
  status: "succeeded" | "inconclusive" | "failed" | "running";
  headline: string;
  subhead: string;
  metrics: WorkflowProductMetric[];
  decisionCards: WorkflowProductCard[];
  nextAction: string;
}

export interface WorkflowArtifactRef {
  name: string;
  path: string;
  seq: number;
  time: string;
  invocation: number;
}

export interface WorkflowRunInsight {
  runId: string;
  runDir: string;
  status: "running" | "completed" | "failed";
  harness: string;
  adapter: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  maxSeq: number;
  cacheHits: number;
  cacheMisses: number;
  events: number;
  journalEntries: number;
  phases: string[];
  phaseMarkers: WorkflowPhaseMarker[];
  agents: WorkflowAgentSpan[];
  eventMarkers: WorkflowEventMarker[];
  eventCounts: WorkflowEventCount[];
  agentStarts: number;
  agentCompletions: number;
  cachedAgents: number;
  rawAdapterEvents: number;
  artifacts: number;
  artifactRefs: WorkflowArtifactRef[];
  totalTokens: number;
  finalPreview: string;
  debug: WorkflowRunDebug;
  product: WorkflowProductView;
}

interface MutableAgentSpan {
  laneId: string;
  taskId: string;
  label: string;
  invocation: number;
  status: "completed" | "failed" | "cached" | "running";
  startSeq: number;
  endSeq: number;
  startTime: string;
  endTime: string;
  toolCalls: number;
  rawEvents: number;
  rawText: number;
  filesChanged: number;
  tokens: number;
  finalPreview: string;
}

interface AnnotatedTimedWorkflowEvent extends TimedWorkflowEvent {
  invocation: number;
}

interface ArtifactPayload {
  name: string;
  path: string;
  data: unknown;
}

type TraceStep =
  | { kind: "agent"; seq: number; value: WorkflowAgentSpan }
  | { kind: "artifact"; seq: number; value: WorkflowArtifactRef };

export async function buildWorkflowInsightsSite(
  options: WorkflowInsightsOptions,
): Promise<{ htmlPath: string; dataPath: string; report: WorkflowInsightsReport }> {
  const outputDir = path.resolve(options.workspaceRoot, options.outputDir ?? "site");
  const report = await collectWorkflowInsights(options);
  await mkdir(outputDir, { recursive: true });

  const htmlPath = path.join(outputDir, "workflow-insights.html");
  const dataPath = path.join(outputDir, "workflow-insights-data.json");
  await writeFile(dataPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(htmlPath, renderInsightsHtml(report), "utf8");

  return { htmlPath, dataPath, report };
}

export async function collectWorkflowInsights(
  options: WorkflowInsightsOptions,
): Promise<WorkflowInsightsReport> {
  const runtimeRoot = path.resolve(options.workspaceRoot, options.runtimeRoot ?? ".agent-runtime");
  const summaryPaths = await findFiles(runtimeRoot, "summary.json");
  const runs: WorkflowRunInsight[] = [];

  for (const summaryPath of summaryPaths) {
    const runDir = path.dirname(summaryPath);
    const summary = JSON.parse(await readFile(summaryPath, "utf8")) as Record<string, unknown>;
    const events = await readJsonl<TimedWorkflowEvent>(path.join(runDir, "events.jsonl"));
    const journal = await readJsonl<unknown>(path.join(runDir, "journal.jsonl"));
    const artifactCount = await countFiles(path.join(runDir, "artifacts"));
    const artifactPayloads = await readArtifactPayloads(events);
    runs.push(toRunInsight(runDir, summary, events, journal.length, artifactCount, artifactPayloads));
  }

  runs.sort((a, b) => a.runDir.localeCompare(b.runDir));

  const adapterMap = new Map<string, { id: string; runs: number; completions: number; tokens: number }>();
  for (const run of runs) {
    const current = adapterMap.get(run.adapter) ?? {
      id: run.adapter,
      runs: 0,
      completions: 0,
      tokens: 0,
    };
    current.runs += 1;
    current.completions += run.agentCompletions;
    current.tokens += run.totalTokens;
    adapterMap.set(run.adapter, current);
  }

  const totals = {
    runs: runs.length,
    adapters: adapterMap.size,
    events: sum(runs, (run) => run.events),
    journalEntries: sum(runs, (run) => run.journalEntries),
    agentStarts: sum(runs, (run) => run.agentStarts),
    agentCompletions: sum(runs, (run) => run.agentCompletions),
    cachedAgents: sum(runs, (run) => run.cachedAgents),
    cacheHits: sum(runs, (run) => run.cacheHits),
    cacheMisses: sum(runs, (run) => run.cacheMisses),
    artifacts: sum(runs, (run) => run.artifacts),
    totalTokens: sum(runs, (run) => run.totalTokens),
    totalDurationMs: sum(runs, (run) => run.durationMs),
  };

  return {
    generatedAt: new Date().toISOString(),
    totals,
    adapters: Array.from(adapterMap.values()).sort((a, b) => b.runs - a.runs),
    runs,
    recommendations: buildRecommendations(runs, totals),
  };
}

function toRunInsight(
  runDir: string,
  summary: Record<string, unknown>,
  events: TimedWorkflowEvent[],
  journalEntries: number,
  artifacts: number,
  artifactPayloads: ArtifactPayload[],
): WorkflowRunInsight {
  const harness = getRecord(summary.harness);
  const adapter = getRecord(summary.adapter);
  const final = summary.final;
  const annotatedEvents = annotateEvents(events);
  const phases = events
    .map((entry) => entry.event)
    .filter((event) => event.type === "phase")
    .map((event) => event.name);
  const taskCompletedEvents = events
    .map((entry) => entry.event)
    .filter((event) => event.type === "task_completed");
  const startedAt = firstTime(events);
  const completedAt = lastTime(events);
  const phaseMarkers = annotatedEvents.flatMap((entry) => entry.event.type === "phase"
    ? [{ name: entry.event.name, seq: entry.seq, time: entry.time, invocation: entry.invocation }]
    : []);
  const artifactRefs = annotatedEvents.flatMap((entry) => entry.event.type === "artifact"
    ? [{ name: entry.event.name, path: entry.event.path, seq: entry.seq, time: entry.time, invocation: entry.invocation }]
    : []);
  const eventMarkers = annotatedEvents.map(toEventMarker);
  const agents = buildAgentSpans(annotatedEvents);
  const explicitStatus = stringValue(summary.status, "");
  const hasFinal = summary.final !== null && summary.final !== undefined;
  const failed = explicitStatus === "failed" || events.some((entry) => entry.event.type === "task_failed");
  const completed = explicitStatus === "completed"
    || events.some((entry) => entry.event.type === "workflow_completed")
    || (explicitStatus === "" && hasFinal);

  const run: Omit<WorkflowRunInsight, "debug" | "product"> = {
    runId: stringValue(summary.runId, path.basename(runDir)),
    runDir,
    status: failed ? "failed" : completed ? "completed" : "running",
    harness: stringValue(harness.name, "unknown"),
    adapter: stringValue(adapter.id, inferAdapter(summary, events)),
    startedAt,
    completedAt,
    durationMs: durationMs(startedAt, completedAt),
    maxSeq: Math.max(1, ...events.map((entry) => entry.seq)),
    cacheHits: numberValue(summary.cacheHits),
    cacheMisses: numberValue(summary.cacheMisses),
    events: events.length,
    journalEntries,
    phases: Array.from(new Set(phases)),
    phaseMarkers,
    agents,
    eventMarkers,
    eventCounts: countEventKinds(eventMarkers),
    agentStarts: countEvents(events, "task_started"),
    agentCompletions: taskCompletedEvents.length,
    cachedAgents: countEvents(events, "task_cached"),
    rawAdapterEvents: countEvents(events, "adapter_raw_event"),
    artifacts,
    artifactRefs,
    totalTokens: taskCompletedEvents.reduce((total, event) => total + usageTokens(event.usage), 0),
    finalPreview: preview(final),
  };

  return {
    ...run,
    debug: diagnoseRun(run),
    product: buildProductView(run, artifactPayloads),
  };
}

function buildProductView(
  run: Omit<WorkflowRunInsight, "debug" | "product">,
  artifactPayloads: ArtifactPayload[],
): WorkflowProductView {
  const autoresearchReport = [...artifactPayloads].reverse().find((artifact) => artifact.name === "autoresearch-report");
  const autoresearchData = autoresearchReport?.data;
  if (run.harness === "autoresearcher-loop" && isRecord(autoresearchData)) {
    return buildAutoresearchProductView(run, autoresearchData);
  }

  const upgradeBrief = [...artifactPayloads].reverse().find((artifact) => artifact.name === "product-visualization-upgrade-brief");
  const upgradeData = upgradeBrief?.data;
  if (run.harness === "product-visualization-upgrade" && isRecord(upgradeData)) {
    return buildReviewProductView(run, upgradeData);
  }

  return buildGenericProductView(run);
}

function buildAutoresearchProductView(
  run: Omit<WorkflowRunInsight, "debug" | "product">,
  report: Record<string, unknown>,
): WorkflowProductView {
  const program = getRecord(report.program);
  const topic = stringValue(program.topic, stringValue(getRecord(report.incumbent).title, run.runId));
  const baselineMetric = numberValue(report.baselineMetric);
  const finalMetric = numberValue(report.finalMetric);
  const improvement = numberValue(report.improvement);
  const acceptedRounds = numberValue(report.acceptedRounds);
  const rounds = Array.isArray(report.rounds) ? report.rounds.filter(isRecord) : [];
  const status = finalMetric < baselineMetric && acceptedRounds > 0 ? "succeeded" : "inconclusive";
  const percent = baselineMetric === 0 ? 0 : (improvement / baselineMetric) * 100;
  const incumbent = getRecord(report.incumbent);
  const topResult = extractProposalTitle(stringValue(incumbent.proposal, stringValue(incumbent.title, "Final incumbent")));
  const decisionCards = rounds.map((round) => {
    const winner = getRecord(round.winner);
    const accepted = Boolean(round.accepted);
    const proposal = stringValue(winner.proposal, stringValue(winner.title, "Candidate"));
    const metric = numberValue(winner.metric);
    const delta = numberValue(winner.delta);
    return {
      title: `Round ${numberValue(round.round)}: ${extractProposalTitle(proposal)}`,
      status: accepted ? "accepted" as const : "rejected" as const,
      metric: `${formatMetric(metric)} (${delta >= 0 ? "+" : ""}${formatMetric(delta)})`,
      detail: accepted
        ? "Kept as the new incumbent."
        : "Rejected or reverted after evaluator critique.",
    };
  });

  return {
    kind: "autoresearch",
    status,
    headline: `${topic}: ${formatMetric(baselineMetric)} -> ${formatMetric(finalMetric)}`,
    subhead: `${acceptedRounds} accepted round(s), ${rounds.length} candidate(s), ${formatMetric(improvement)} improvement (${percent.toFixed(1)}%). Top result: ${topResult}.`,
    metrics: [
      { label: "Final Metric", value: formatMetric(finalMetric), hint: "lower is better", tone: status === "succeeded" ? "good" : "warn" },
      { label: "Improvement", value: formatMetric(improvement), hint: `${percent.toFixed(1)}% from baseline`, tone: improvement > 0 ? "good" : "warn" },
      { label: "Accepted", value: String(acceptedRounds), hint: `${rounds.length} round(s) evaluated`, tone: acceptedRounds > 0 ? "good" : "neutral" },
      { label: "Workers", value: String(run.agentCompletions), hint: `${run.adapter} agents`, tone: run.adapter === "mock" ? "neutral" : "good" },
    ],
    decisionCards,
    nextAction: "Verify the accepted idea against a real objective before treating this simulated metric as product truth.",
  };
}

function buildReviewProductView(
  run: Omit<WorkflowRunInsight, "debug" | "product">,
  payload: Record<string, unknown>,
): WorkflowProductView {
  return {
    kind: "review",
    status: "succeeded",
    headline: "Product, design, and technical leads produced an upgrade brief",
    subhead: "The workflow reviewed the current dashboard and synthesized a concrete implementation plan.",
    metrics: [
      { label: "Reviews", value: "3", hint: "product/design/technical", tone: "good" },
      { label: "Agents", value: String(run.agentCompletions), hint: run.adapter, tone: run.adapter === "mock" ? "neutral" : "good" },
      { label: "Artifacts", value: String(run.artifacts), hint: "upgrade brief", tone: run.artifacts > 0 ? "good" : "warn" },
      { label: "Tokens", value: formatCompact(run.totalTokens), hint: "reported usage", tone: "neutral" },
    ],
    decisionCards: [
      { title: "Product Lead", status: "accepted", metric: "Outcome first", detail: preview(payload.product) },
      { title: "Design Lead", status: "accepted", metric: "Hierarchy", detail: preview(payload.design) },
      { title: "Technical Lead", status: "accepted", metric: "Implementation", detail: preview(payload.technical) },
    ],
    nextAction: "Implement the synthesized build brief, then validate the generated page with the browser and Runtime Doctor.",
  };
}

function buildGenericProductView(run: Omit<WorkflowRunInsight, "debug" | "product">): WorkflowProductView {
  const failed = run.agents.filter((agent) => agent.status === "failed").length;
  const running = run.status === "running";
  const status = running ? "running" : failed > 0 ? "failed" : "succeeded";
  return {
    kind: "generic",
    status,
    headline: running ? `${run.harness} running on ${run.adapter}` : `${run.harness} completed on ${run.adapter}`,
    subhead: `${run.agentCompletions} completed agent lane(s), ${run.cachedAgents} cache replay lane(s), ${run.artifacts} artifact(s).`,
    metrics: [
      { label: "Agents", value: String(run.agentCompletions), hint: `${run.cachedAgents} cached`, tone: failed > 0 ? "bad" : "good" },
      { label: "Events", value: String(run.events), hint: `max seq ${run.maxSeq}`, tone: "neutral" },
      { label: "Artifacts", value: String(run.artifacts), hint: "durable outputs", tone: run.artifacts > 0 ? "good" : "warn" },
      { label: "Tokens", value: formatCompact(run.totalTokens), hint: "reported usage", tone: "neutral" },
    ],
    decisionCards: run.phases.slice(0, 6).map((phase, index) => ({
      title: phase,
      status: index === run.phases.length - 1 ? "accepted" : "neutral",
      metric: "phase",
      detail: "Workflow control-flow milestone.",
    })),
    nextAction: running
      ? "Keep this page open; the run viewer refreshes as new events arrive."
      : failed > 0 ? "Inspect failed agent lanes in the technical trace." : "Open technical trace only when you need event-level evidence.",
  };
}

function annotateEvents(events: TimedWorkflowEvent[]): AnnotatedTimedWorkflowEvent[] {
  let invocation = 0;
  return events.map((entry) => {
    if (entry.event.type === "workflow_started") invocation += 1;
    return {
      ...entry,
      invocation: Math.max(1, invocation),
    };
  });
}

function buildAgentSpans(events: AnnotatedTimedWorkflowEvent[]): WorkflowAgentSpan[] {
  const spans = new Map<string, MutableAgentSpan>();
  const activeSpanKeys = new Map<string, string>();

  const taskScope = (entry: AnnotatedTimedWorkflowEvent, taskId: string): string => `${entry.invocation}:${taskId}`;

  const startSpan = (
    taskId: string,
    entry: AnnotatedTimedWorkflowEvent,
    label: string,
    status: MutableAgentSpan["status"] = "running",
  ): MutableAgentSpan => {
    const laneId = `${entry.invocation}:${taskId}:${entry.seq}`;
    const next: MutableAgentSpan = {
      laneId,
      taskId,
      label,
      invocation: entry.invocation,
      status,
      startSeq: entry.seq,
      endSeq: entry.seq,
      startTime: entry.time,
      endTime: entry.time,
      toolCalls: 0,
      rawEvents: 0,
      rawText: 0,
      filesChanged: 0,
      tokens: 0,
      finalPreview: "",
    };
    spans.set(laneId, next);
    activeSpanKeys.set(taskScope(entry, taskId), laneId);
    return next;
  };

  const ensureSpan = (
    taskId: string,
    entry: AnnotatedTimedWorkflowEvent,
    label: string,
    status: MutableAgentSpan["status"] = "running",
  ): MutableAgentSpan => {
    const laneId = activeSpanKeys.get(taskScope(entry, taskId));
    const existing = laneId ? spans.get(laneId) : undefined;
    if (existing) {
      if (existing.label === taskId && label !== taskId) existing.label = label;
      existing.endSeq = Math.max(existing.endSeq, entry.seq);
      existing.endTime = laterTime(existing.endTime, entry.time);
      return existing;
    }

    return startSpan(taskId, entry, label, status);
  };

  for (const entry of events) {
    const event = entry.event;
    if (event.type === "task_started") {
      startSpan(event.taskId, entry, event.label);
    } else if (event.type === "task_cached") {
      const span = startSpan(event.taskId, entry, event.label, "cached");
      span.status = "cached";
    } else if (event.type === "task_completed") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.status = "completed";
      span.endSeq = entry.seq;
      span.endTime = entry.time;
      span.tokens += usageTokens(event.usage);
      span.finalPreview = preview(event.finalText);
    } else if (event.type === "task_failed") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.status = "failed";
      span.endSeq = entry.seq;
      span.endTime = entry.time;
      span.finalPreview = preview(event.error);
    } else if (event.type === "tool_call_started") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.toolCalls += 1;
    } else if (event.type === "adapter_raw_event") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.rawEvents += 1;
    } else if (event.type === "adapter_raw_text") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.rawText += 1;
    } else if (event.type === "file_changed") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.filesChanged += 1;
    }
  }

  return Array.from(spans.values())
    .map((span) => ({
      ...span,
      durationMs: span.status === "cached" ? 0 : durationMs(span.startTime, span.endTime),
    }))
    .sort((a, b) => a.startSeq - b.startSeq || a.laneId.localeCompare(b.laneId));
}

function toEventMarker(entry: AnnotatedTimedWorkflowEvent): WorkflowEventMarker {
  const event = entry.event;
  const taskId = taskIdForEvent(event);
  const kind = kindForEvent(event);
  return {
    seq: entry.seq,
    time: entry.time,
    kind,
    label: labelForEvent(event),
    lane: taskId ? `${entry.invocation}:${taskId}` : (event.type === "phase" ? "phase" : "runtime"),
    taskId,
    invocation: entry.invocation,
  };
}

function kindForEvent(event: WorkflowEvent): WorkflowEventKind {
  switch (event.type) {
    case "workflow_started":
    case "workflow_completed":
      return "workflow";
    case "phase":
      return "phase";
    case "log":
      return "log";
    case "task_started":
      return "agent_start";
    case "task_cached":
      return "agent_cached";
    case "task_completed":
      return "agent_done";
    case "task_failed":
      return "failure";
    case "tool_call_started":
    case "tool_call_completed":
    case "approval_requested":
      return "tool";
    case "adapter_raw_event":
    case "adapter_raw_text":
    case "text_delta":
      return "adapter";
    case "file_changed":
      return "file";
    case "artifact":
      return "artifact";
  }
}

function labelForEvent(event: WorkflowEvent): string {
  switch (event.type) {
    case "workflow_started":
      return `workflow started: ${event.harness.name}`;
    case "workflow_completed":
      return "workflow completed";
    case "phase":
      return event.name;
    case "log":
      return event.message;
    case "task_started":
      return `started ${event.label}`;
    case "task_cached":
      return `cache hit ${event.label}`;
    case "task_completed":
      return "agent completed";
    case "task_failed":
      return `agent failed: ${event.error}`;
    case "tool_call_started":
      return `tool started ${event.tool}`;
    case "tool_call_completed":
      return "tool completed";
    case "approval_requested":
      return "approval requested";
    case "adapter_raw_event":
      return `adapter event ${event.adapter}`;
    case "adapter_raw_text":
      return `${event.adapter} ${event.stream}`;
    case "text_delta":
      return "text delta";
    case "file_changed":
      return `${event.changeType} ${event.path}`;
    case "artifact":
      return `artifact ${event.name}`;
  }
}

function taskIdForEvent(event: WorkflowEvent): string | null {
  switch (event.type) {
    case "adapter_raw_event":
    case "adapter_raw_text":
    case "text_delta":
    case "tool_call_started":
    case "tool_call_completed":
    case "approval_requested":
    case "file_changed":
    case "task_started":
    case "task_cached":
    case "task_completed":
    case "task_failed":
      return event.taskId;
    default:
      return null;
  }
}

function countEventKinds(markers: WorkflowEventMarker[]): WorkflowEventCount[] {
  const order: WorkflowEventKind[] = [
    "workflow",
    "phase",
    "agent_start",
    "agent_done",
    "agent_cached",
    "tool",
    "adapter",
    "artifact",
    "file",
    "failure",
    "log",
  ];
  return order
    .map((kind) => ({ kind, count: markers.filter((marker) => marker.kind === kind).length }))
    .filter((item) => item.count > 0);
}

export function renderInsightsHtml(report: WorkflowInsightsReport): string {
  const cacheTotal = report.totals.cacheHits + report.totals.cacheMisses;
  const cacheRate = cacheTotal === 0 ? 0 : Math.round((report.totals.cacheHits / cacheTotal) * 100);
  const maxDuration = Math.max(1, ...report.runs.map((run) => run.durationMs));
  const defaultRun = selectDefaultRun(report.runs);
  const dataJson = escapeScriptJson(JSON.stringify(report));

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Workflow Run Review</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #182230;
      --muted: #667085;
      --soft: #f6f8fb;
      --paper: #f8fafc;
      --panel: #ffffff;
      --line: #d7deea;
      --line-strong: #b8c3d3;
      --blue: #1d5fd1;
      --teal: #087f8c;
      --green: #12715b;
      --amber: #a15c00;
      --red: #b42318;
      --violet: #6b4bc1;
      --charcoal: #344054;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--ink);
      background: var(--paper);
    }
    header {
      padding: 26px 32px 18px;
      border-bottom: 1px solid var(--line);
      background: var(--panel);
    }
    h1, h2, h3, p { margin: 0; }
    h1 { font-size: 28px; font-weight: 740; letter-spacing: 0; }
    h2 { font-size: 17px; margin-bottom: 10px; }
    h3 { font-size: 13px; margin-bottom: 5px; }
    button, input { font: inherit; }
    .subhead { margin-top: 6px; color: var(--muted); max-width: 940px; }
    main { max-width: 1440px; margin: 0 auto; padding: 22px; }
    section { margin-bottom: 20px; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px;
    }
    .metric, .panel, .run-button, .detail-box {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 8px;
    }
    .metric { padding: 13px 14px; min-height: 88px; }
    .label {
      color: var(--muted);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: .05em;
    }
    .value { margin-top: 7px; font-size: 25px; font-weight: 760; }
    .hint { margin-top: 4px; color: var(--muted); font-size: 12px; }
    .panel { padding: 16px; }
    .layout {
      display: grid;
      grid-template-columns: 320px minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    .run-list { display: grid; gap: 9px; }
    .run-button {
      display: grid;
      width: 100%;
      gap: 8px;
      padding: 12px;
      text-align: left;
      color: inherit;
      cursor: pointer;
    }
    .run-button[data-status="succeeded"] { box-shadow: inset 3px 0 0 var(--green); }
    .run-button[data-status="inconclusive"] { box-shadow: inset 3px 0 0 var(--amber); }
    .run-button[data-status="failed"] { box-shadow: inset 3px 0 0 var(--red); }
    .run-button[data-status="running"] { box-shadow: inset 3px 0 0 var(--teal); }
    .run-button[aria-selected="true"] {
      border-color: var(--blue);
      box-shadow: inset 4px 0 0 var(--blue);
    }
    .run-outcome {
      color: var(--charcoal);
      font-size: 13px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .run-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 5px 8px;
      color: var(--muted);
      font-size: 12px;
    }
    .run-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .badge {
      display: inline-flex;
      align-items: center;
      width: fit-content;
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 2px 8px;
      color: var(--muted);
      font-size: 12px;
      white-space: nowrap;
    }
    .badge.real { color: var(--green); border-color: #a8d7c6; background: #effaf6; }
    .badge.cache { color: var(--amber); border-color: #e6c99b; background: #fff8ed; }
    .badge.fail { color: var(--red); border-color: #f0b7b3; background: #fff4f3; }
    .micro-bars { display: grid; gap: 5px; }
    .micro-row { display: grid; grid-template-columns: 64px 1fr 42px; gap: 7px; align-items: center; }
    .track { height: 8px; border-radius: 999px; background: #edf1f6; overflow: hidden; }
    .fill { height: 100%; background: var(--blue); }
    .fill.green { background: var(--green); }
    .fill.amber { background: var(--amber); }
    .fill.teal { background: var(--teal); }
    .timeline-shell, .runtime-shell { display: grid; gap: 14px; }
	    .run-summary {
	      display: grid;
	      grid-template-columns: minmax(0, 1.4fr) repeat(4, minmax(96px, .35fr));
	      gap: 10px;
	      align-items: stretch;
	    }
	    .detail-box { padding: 11px 12px; background: #fbfcfe; }
	    .detail-box strong { display: block; font-size: 17px; }
    .product-hero {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(260px, .8fr);
      gap: 16px;
      padding: 16px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fbfcfe;
    }
    .product-title {
      display: grid;
      gap: 8px;
      min-width: 0;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      width: fit-content;
      border-radius: 999px;
      border: 1px solid var(--line);
      padding: 3px 9px;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .04em;
    }
    .status-pill.succeeded { color: var(--green); background: #effaf6; border-color: #a8d7c6; }
    .status-pill.inconclusive { color: var(--amber); background: #fff8ed; border-color: #e6c99b; }
    .status-pill.failed { color: var(--red); background: #fff4f3; border-color: #f0b7b3; }
    .status-pill.running { color: var(--teal); background: #effbfc; border-color: #a7dce2; }
    .product-title h2 {
      margin: 0;
      font-size: 24px;
      line-height: 1.15;
      letter-spacing: 0;
    }
    .product-metrics {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .product-metric {
      border: 1px solid var(--line);
      border-radius: 7px;
      background: var(--panel);
      padding: 10px;
      min-width: 0;
    }
    .product-metric strong {
      display: block;
      margin-top: 4px;
      font-size: 18px;
    }
    .product-metric.good { border-color: #b9dccf; }
    .product-metric.warn { border-color: #e6c99b; }
    .product-metric.bad { border-color: #f0b7b3; }
    .case-file {
      display: grid;
      gap: 8px;
      padding: 10px;
      border: 1px solid var(--line);
      border-left: 3px solid var(--blue);
      border-radius: 7px;
      background: #f8fafc;
    }
    .case-file h2 {
      margin: 0;
      font-size: 14px;
      line-height: 1.25;
    }
    .case-steps {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 8px;
    }
    .case-step {
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: 7px;
      background: var(--panel);
      padding: 8px 9px;
      font-size: 12px;
      color: var(--muted);
    }
    .case-step strong {
      display: block;
      margin-bottom: 3px;
      color: var(--charcoal);
      font-size: 12px;
    }
    .decision-board {
      display: grid;
      gap: 10px;
    }
    .decision-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 10px;
    }
    .decision-card {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel);
      padding: 12px;
      min-width: 0;
    }
    .decision-card.accepted { border-color: #a8d7c6; box-shadow: inset 0 3px 0 var(--green); }
    .decision-card.rejected { border-color: #e6c99b; box-shadow: inset 0 3px 0 var(--amber); }
    .decision-card.failed { border-color: #f0b7b3; box-shadow: inset 0 3px 0 var(--red); }
    .decision-card h3 {
      font-size: 14px;
      line-height: 1.25;
      margin-bottom: 8px;
    }
    .decision-card .decision-meta {
      font-weight: 700;
      color: var(--charcoal);
      margin-bottom: 6px;
    }
    .next-action {
      border-left: 3px solid var(--blue);
      background: #f3f7ff;
      padding: 9px 11px;
      color: var(--charcoal);
    }
    .decision-sequence {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 6px;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 8px;
      padding: 5px 8px;
      background: #f8fafc;
      border-radius: 5px;
      border: 1px solid var(--line);
    }
    .seq-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--panel);
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      cursor: default;
    }
    .seq-badge.accepted { border-color: #a8d7c6; background: #effaf6; color: var(--green); }
    .seq-badge.rejected { border-color: #e6c99b; background: #fff8ed; color: var(--amber); }
    .seq-sep { color: var(--line); font-size: 11px; user-select: none; }
    .workflow-evidence {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
      padding: 8px 10px;
      background: #f8fafc;
      border: 1px solid var(--line);
      border-left: 3px solid var(--violet);
      border-radius: 7px;
      font-size: 12px;
      color: var(--muted);
    }
    .evidence-label {
      font-weight: 700;
      color: var(--charcoal);
      margin-right: 2px;
    }
    .evidence-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--panel);
      color: var(--charcoal);
      font-size: 11px;
    }
    .evidence-badge.real { border-color: #a8d7c6; background: #effaf6; color: var(--green); }
    .evidence-badge.mock { opacity: .75; }
    .run-trace {
      display: grid;
      gap: 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel);
      padding: 14px;
    }
    .run-trace-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .run-trace-title {
      display: grid;
      gap: 5px;
      min-width: 0;
    }
    .run-trace-title h2 {
      margin: 0;
      font-size: 17px;
    }
    .run-trace-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      color: var(--muted);
      font-size: 12px;
    }
    .trace-flow {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      border: 1px solid var(--line);
      border-radius: 8px;
      overflow: hidden;
      background: #f8fafc;
    }
    .trace-flow-item {
      display: grid;
      gap: 3px;
      padding: 9px 10px;
      border-right: 1px solid var(--line);
      min-width: 0;
    }
    .trace-flow-item:last-child { border-right: 0; }
    .trace-flow-item strong {
      color: var(--charcoal);
      font-size: 12px;
    }
    .trace-flow-item span {
      color: var(--muted);
      font-size: 11px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .trace-phase-list {
      position: relative;
      display: grid;
      gap: 10px;
    }
    .trace-phase-list::before {
      content: "";
      position: absolute;
      left: 17px;
      top: 12px;
      bottom: 12px;
      width: 2px;
      background: var(--line);
    }
    .trace-phase-card {
      position: relative;
      display: grid;
      grid-template-columns: 36px minmax(0, 1fr);
      gap: 10px;
      min-width: 0;
    }
    .trace-phase-index {
      z-index: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--panel);
      color: var(--charcoal);
      font-weight: 740;
      font-size: 12px;
    }
    .trace-phase-main {
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fbfcfe;
      padding: 10px;
    }
    .trace-phase-card.completed .trace-phase-main,
    .trace-phase-card.cached .trace-phase-main { border-left: 3px solid var(--green); }
    .trace-phase-card.running .trace-phase-main { border-left: 3px solid var(--teal); }
    .trace-phase-card.failed .trace-phase-main { border-left: 3px solid var(--red); }
    .trace-phase-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .trace-phase-head h3 {
      margin: 0;
      font-size: 14px;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .trace-phase-stats {
      display: flex;
      flex-wrap: wrap;
      gap: 5px 8px;
      margin-top: 4px;
      color: var(--muted);
      font-size: 12px;
    }
    .trace-step-list {
      display: grid;
      gap: 6px;
      margin-top: 9px;
    }
    .trace-step {
      display: grid;
      grid-template-columns: minmax(150px, .62fr) minmax(0, 1fr) auto;
      gap: 8px;
      align-items: center;
      min-width: 0;
      padding: 7px 0;
      border-top: 1px solid #e8edf4;
    }
    .trace-step:first-child { border-top: 0; padding-top: 0; }
    .trace-step-name {
      min-width: 0;
      color: var(--charcoal);
      font-size: 13px;
      font-weight: 650;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .trace-step-kind {
      color: var(--muted);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: .04em;
    }
    .trace-step-evidence {
      min-width: 0;
      color: var(--muted);
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .trace-details {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel);
      padding: 0;
    }
    .report-details { margin-top: 20px; }
    .trace-details > summary {
      cursor: pointer;
      padding: 12px 14px;
      font-weight: 700;
      color: var(--charcoal);
    }
    .trace-inner {
      display: grid;
      gap: 14px;
      padding: 0 14px 14px;
    }
	    .runtime-map {
	      overflow-x: auto;
	      padding-bottom: 4px;
	    }
    .timeline {
      min-width: 760px;
      display: grid;
      gap: 10px;
    }
    .phase-rail,
    .agent-row {
      display: grid;
      grid-template-columns: 180px minmax(540px, 1fr);
      gap: 12px;
      align-items: center;
    }
    .lane-label {
      min-width: 0;
      color: var(--charcoal);
      font-size: 13px;
    }
    .lane-label .hint { display: block; }
    .lane-label code {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .rail {
      position: relative;
      height: 34px;
      border: 1px solid var(--line);
      border-radius: 7px;
      background:
        repeating-linear-gradient(90deg, #f8fafc 0, #f8fafc 79px, #eef2f7 80px),
        #f8fafc;
    }
    .phase-mark {
      position: absolute;
      top: 4px;
      bottom: 4px;
      width: 2px;
      background: var(--violet);
    }
    .phase-mark span {
      position: absolute;
      left: 6px;
      top: 0;
      max-width: 160px;
      color: var(--violet);
      font-size: 11px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .phase-mark.right span {
      left: auto;
      right: 6px;
      text-align: right;
    }
    .agent-span {
      position: absolute;
      top: 8px;
      height: 16px;
      border-radius: 999px;
      background: var(--green);
      min-width: 8px;
    }
    .agent-span.cached { background: var(--amber); }
    .agent-span.failed { background: var(--red); }
    .agent-span.running { background: var(--teal); }
    .event-dot {
      position: absolute;
      top: 12px;
      width: 10px;
      height: 10px;
      margin-left: -5px;
      border-radius: 50%;
      border: 2px solid var(--panel);
      background: var(--charcoal);
      box-shadow: 0 0 0 1px rgba(0,0,0,.08);
    }
    .event-dot.workflow { background: var(--blue); }
    .event-dot.phase { background: var(--violet); }
    .event-dot.agent_start { background: var(--teal); }
    .event-dot.agent_done { background: var(--green); }
    .event-dot.agent_cached { background: var(--amber); }
    .event-dot.tool { background: var(--blue); }
    .event-dot.adapter { background: #8792a2; }
    .event-dot.artifact { background: var(--amber); }
    .event-dot.file { background: var(--teal); }
    .event-dot.failure { background: var(--red); }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      margin-top: 4px;
    }
    .legend-item { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 12px; }
    .swatch { width: 10px; height: 10px; border-radius: 50%; background: var(--charcoal); }
    .swatch.workflow { background: var(--blue); }
    .swatch.phase { background: var(--violet); }
    .swatch.agent { background: var(--green); }
    .swatch.cache { background: var(--amber); }
    .swatch.adapter { background: #8792a2; }
    .swatch.tool { background: var(--blue); }
    .swatch.fail { background: var(--red); }
    .composition {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 300px;
      gap: 16px;
    }
    .event-stack {
      display: flex;
      height: 24px;
      overflow: hidden;
      border-radius: 7px;
      border: 1px solid var(--line);
      background: #edf1f6;
    }
    .stack-segment { min-width: 2px; }
    .stack-segment.workflow { background: var(--blue); }
    .stack-segment.phase { background: var(--violet); }
    .stack-segment.log { background: var(--charcoal); }
    .stack-segment.agent_start { background: var(--teal); }
    .stack-segment.agent_done { background: var(--green); }
    .stack-segment.agent_cached { background: var(--amber); }
    .stack-segment.tool { background: #4d7edb; }
    .stack-segment.adapter { background: #8792a2; }
    .stack-segment.artifact { background: #c97b1f; }
    .stack-segment.file { background: var(--teal); }
    .stack-segment.failure { background: var(--red); }
    .event-counts { display: grid; gap: 7px; }
    .count-row { display: grid; grid-template-columns: 110px 1fr 42px; gap: 8px; align-items: center; }
    .agent-table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 8px;
      overflow: hidden;
    }
    .agent-table th,
    .agent-table td {
      padding: 9px 10px;
      border-bottom: 1px solid var(--line);
      text-align: left;
      vertical-align: top;
    }
    .agent-table th {
      background: #f1f4f8;
      color: var(--muted);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: .04em;
    }
    .agent-table tr:last-child td { border-bottom: 0; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
    }
    .overview-list { display: grid; gap: 10px; }
    .overview-row {
      display: grid;
      grid-template-columns: 260px minmax(320px, 1fr) 110px;
      gap: 12px;
      align-items: center;
    }
    .overview-track {
      position: relative;
      height: 26px;
      border-radius: 7px;
      background: #edf1f6;
      border: 1px solid var(--line);
      overflow: hidden;
    }
    .overview-fill {
      height: 100%;
      background: var(--teal);
    }
    .overview-fill.real { background: var(--green); }
    .overview-dot {
      position: absolute;
      top: 6px;
      width: 10px;
      height: 10px;
      margin-left: -5px;
      border-radius: 50%;
      background: var(--blue);
      border: 1px solid var(--panel);
    }
    .artifact-list { display: flex; flex-wrap: wrap; gap: 7px; }
    .artifact-pill {
      border-radius: 999px;
      border: 1px solid #e6c99b;
      background: #fff8ed;
      color: var(--amber);
      padding: 3px 8px;
      font-size: 12px;
    }
    .doctor {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fbfcfe;
      padding: 12px;
    }
    .doctor-headline {
      font-weight: 700;
      margin-bottom: 10px;
    }
    .doctor-grid {
      display: grid;
      grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr) minmax(240px, .8fr);
      gap: 12px;
    }
    .doctor-list {
      display: grid;
      gap: 7px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .doctor-list li {
      color: var(--charcoal);
      font-size: 13px;
    }
    .diagnostic {
      border-left: 3px solid var(--line-strong);
      padding: 7px 9px;
      background: var(--panel);
      margin-bottom: 7px;
    }
    .diagnostic.ok { border-left-color: var(--green); }
    .diagnostic.info { border-left-color: var(--blue); }
    .diagnostic.warn { border-left-color: var(--amber); }
    .diagnostic.fail { border-left-color: var(--red); }
    .diagnostic-title {
      display: flex;
      gap: 6px;
      align-items: center;
      font-weight: 680;
    }
    .severity {
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 1px 6px;
      color: var(--muted);
      font-size: 11px;
      text-transform: uppercase;
    }
    .severity.ok { color: var(--green); border-color: #a8d7c6; background: #effaf6; }
    .severity.info { color: var(--blue); border-color: #b9cbf1; background: #f3f7ff; }
    .severity.warn { color: var(--amber); border-color: #e6c99b; background: #fff8ed; }
    .severity.fail { color: var(--red); border-color: #f0b7b3; background: #fff4f3; }
    .recommendation {
      border-left: 3px solid var(--blue);
      padding: 8px 10px;
      background: #f9fbff;
      margin-bottom: 8px;
    }
    .empty { color: var(--muted); font-size: 13px; }
    @media (max-width: 980px) {
      header { padding: 22px 18px 16px; }
      main { padding: 16px; }
	      .layout, .composition, .run-summary, .doctor-grid, .product-hero, .product-metrics, .case-steps, .trace-flow, .trace-step { grid-template-columns: 1fr; }
      .trace-flow-item { border-right: 0; border-bottom: 1px solid var(--line); }
      .trace-flow-item:last-child { border-bottom: 0; }
      .overview-row { grid-template-columns: 1fr; gap: 6px; }
      .phase-rail, .agent-row { grid-template-columns: 140px minmax(420px, 1fr); }
      .agent-table { display: block; overflow-x: auto; }
    }
  </style>
</head>
<body>
  <header>
    <h1>Workflow Run Review</h1>
    <p class="subhead">Outcome-first runtime review for Open Agent Worfklow workflows. Start with the selected run's result, inspect the decision loop, then expand the technical trace only when the evidence needs debugging.</p>
  </header>
  <main>
    <section class="layout">
      <aside class="panel">
        <h2>Runs</h2>
        <div class="run-list" id="run-list">
          ${report.runs.map((run) => runButton(run)).join("")}
        </div>
      </aside>

      <section class="runtime-shell timeline-shell" aria-live="polite">
        <div id="selected-runtime">${defaultRun ? renderSelectedRun(defaultRun) : "<p class=\"empty\">No workflow runs found.</p>"}</div>
      </section>
    </section>

    <details class="trace-details report-details">
      <summary>All Runs & Telemetry <span class="hint">${report.totals.runs} runs · ${report.totals.events} events · ${report.totals.artifacts} artifacts · ${cacheRate}% cache hit rate</span></summary>
      <div class="trace-inner">
        <div class="grid" aria-label="Summary metrics">
          ${metric("Runs", report.totals.runs, "workflow executions found")}
          ${metric("Adapters", report.totals.adapters, "distinct worker backends")}
          ${metric("Agent Calls", report.totals.agentStarts + report.totals.cachedAgents, "live starts plus cache hits")}
          ${metric("Cache Hit Rate", `${cacheRate}%`, `${report.totals.cacheHits} hits / ${cacheTotal} decisions`)}
          ${metric("Artifacts", report.totals.artifacts, "durable files emitted")}
          ${metric("Trace Span", formatDuration(report.totals.totalDurationMs), "sum of persisted run timelines")}
        </div>
        <div>
          <h2>Run Overview</h2>
          <div class="overview-list">
            ${report.runs.map((run) => overviewRow(run, maxDuration)).join("")}
          </div>
        </div>
        <div class="composition">
          <div>
            <h2>Adapter Mix</h2>
            <div class="micro-bars">
              ${report.adapters.map((adapter) => metricBar(adapter.id, adapter.runs, report.totals.runs, "green")).join("")}
            </div>
          </div>
          <div>
            <h2>Recommendations</h2>
            ${report.recommendations.map((item) => `<div class="recommendation">${escapeHtml(item)}</div>`).join("")}
          </div>
        </div>
      </div>
    </details>
  </main>
  <script id="workflow-insights-data" type="application/json">${dataJson}</script>
  <script>
    let report = JSON.parse(document.getElementById("workflow-insights-data").textContent);
    let selected = new URLSearchParams(location.search).get("run") || ${JSON.stringify(defaultRun?.runId ?? "")};
    const runList = document.getElementById("run-list");
    const selectedRuntime = document.getElementById("selected-runtime");

    function escapeHtml(value) {
      return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function pct(seq, maxSeq) {
      return Math.max(0, Math.min(100, ((seq - 1) / Math.max(1, maxSeq - 1)) * 100));
    }

    function formatNumber(value) {
      return new Intl.NumberFormat().format(value || 0);
    }

    function formatDuration(ms) {
      if (!ms) return "0ms";
      if (ms < 1000) return Math.round(ms) + "ms";
      if (ms < 60000) return (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + "s";
      return (ms / 60000).toFixed(1) + "m";
    }

    function activate(runId, updateUrl = true) {
      const run = report.runs.find((item) => item.runId === runId) || report.runs[report.runs.length - 1];
      if (!run) return;
      selected = run.runId;
      selectedRuntime.innerHTML = renderSelectedRun(run);
      for (const button of runList.querySelectorAll("button[data-run-id]")) {
        button.setAttribute("aria-selected", String(button.dataset.runId === run.runId));
      }
      if (updateUrl) {
        const url = new URL(location.href);
        url.searchParams.set("run", run.runId);
        history.replaceState(null, "", url);
      }
    }

    function renderRunButton(run) {
      const real = run.adapter !== "mock";
      const primaryMetric = run.product && run.product.metrics ? run.product.metrics[0] : null;
      return '<button class="run-button" type="button" data-run-id="' + escapeHtml(run.runId) + '" data-status="' + escapeHtml(run.product.status) + '" aria-selected="false">' +
        '<div class="run-heading"><div><h3>' + escapeHtml(run.harness) + '</h3><div class="hint"><code>' + escapeHtml(run.runId) + '</code></div></div>' +
        '<span class="status-pill ' + escapeHtml(run.product.status) + '">' + escapeHtml(run.product.status) + '</span></div>' +
        '<div class="run-outcome">' + escapeHtml(run.product.headline) + '</div>' +
        '<div class="run-meta"><span>' + (primaryMetric ? escapeHtml(primaryMetric.label) + ' ' + escapeHtml(primaryMetric.value) : run.agentCompletions + ' agents') + '</span>' +
        '<span>' + formatDuration(run.durationMs) + '</span><span class="badge ' + (real ? "real" : "") + '">' + escapeHtml(run.adapter) + '</span></div></button>';
    }

    function renderRunList() {
      runList.innerHTML = report.runs.map(renderRunButton).join("");
    }

    runList.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-run-id]");
      if (button) activate(button.dataset.runId);
    });

    async function refreshReport() {
      if (location.protocol === "file:") return;
      try {
        const response = await fetch("/api/insights", { cache: "no-store" });
        if (!response.ok) return;
        report = await response.json();
        renderRunList();
        activate(selected, false);
      } catch {
        // Static exports and stopped local servers should stay readable.
      }
    }

    function renderSelectedRun(run) {
      const maxEventCount = Math.max(1, ...run.eventCounts.map((item) => item.count));
      return \`
        \${renderProductHero(run)}
        \${renderCaseFile(run)}
        \${renderDecisionBoard(run)}
        \${renderWorkflowEvidence(run)}
        \${renderRunTrace(run)}
        \${renderDoctorSection(run)}
        <details class="trace-details">
          <summary>[\${escapeHtml(run.adapter)}] Technical Trace <span class="hint">\${formatNumber(run.events)} events · \${run.agents.length} lanes · \${run.artifacts} artifacts</span></summary>
          <div class="trace-inner">
            <div class="run-summary">
              <div class="detail-box">
                <div class="label">Selected Harness</div>
                <strong>\${escapeHtml(run.harness)}</strong>
                <div class="hint"><code>\${escapeHtml(run.runId)}</code> · \${escapeHtml(run.adapter)}</div>
              </div>
              <div class="detail-box"><div class="label">Events</div><strong>\${formatNumber(run.events)}</strong><div class="hint">max seq \${run.maxSeq}</div></div>
              <div class="detail-box"><div class="label">Agents</div><strong>\${run.agents.length}</strong><div class="hint">\${run.agentCompletions} completed</div></div>
              <div class="detail-box"><div class="label">Trace Span</div><strong>\${formatDuration(run.durationMs)}</strong><div class="hint">\${escapeHtml(run.startedAt)}</div></div>
              <div class="detail-box"><div class="label">Tokens</div><strong>\${formatNumber(run.totalTokens)}</strong><div class="hint">\${run.cacheHits} cache hits</div></div>
            </div>
            <div class="legend">
              <span class="legend-item"><span class="swatch workflow"></span>workflow</span>
              <span class="legend-item"><span class="swatch phase"></span>phase</span>
              <span class="legend-item"><span class="swatch agent"></span>agent span</span>
              <span class="legend-item"><span class="swatch cache"></span>cache/artifact</span>
              <span class="legend-item"><span class="swatch adapter"></span>adapter stream</span>
              <span class="legend-item"><span class="swatch tool"></span>tool</span>
              <span class="legend-item"><span class="swatch fail"></span>failure</span>
            </div>
            <div class="runtime-map">
              <div class="timeline">
                <div class="phase-rail">
                  <div class="lane-label"><strong>Phases</strong> <span class="hint">script control flow</span></div>
                  <div class="rail">
                    \${run.phaseMarkers.map((phase, index) => phaseMark(phase, index, run)).join("")}
                    \${run.eventMarkers.filter((marker) => marker.kind === "workflow").map((marker) => eventDot(marker, run.maxSeq)).join("")}
                  </div>
                </div>
                \${run.agents.map((agent) => agentRow(agent, run)).join("")}
              </div>
            </div>
            <div class="composition">
              <div>
                <h2>Event Composition</h2>
                <div class="event-stack" aria-label="Event composition">
                  \${run.eventCounts.map((item) => \`<span class="stack-segment \${item.kind}" style="width:\${Math.max(2, (item.count / Math.max(1, run.events)) * 100)}%" title="\${item.kind}: \${item.count}"></span>\`).join("")}
                </div>
                <div class="event-counts" style="margin-top:10px">
                  \${run.eventCounts.map((item) => \`
                    <div class="count-row">
                      <code>\${escapeHtml(item.kind)}</code>
                      <div class="track"><div class="fill \${item.kind === "agent_cached" ? "amber" : item.kind === "adapter" ? "teal" : ""}" style="width:\${Math.max(3, (item.count / maxEventCount) * 100)}%"></div></div>
                      <span>\${item.count}</span>
                    </div>
                  \`).join("")}
                </div>
              </div>
              <div>
                <h2>Artifacts</h2>
                <div class="artifact-list">
                  \${run.artifactRefs.length ? run.artifactRefs.map((artifact) => \`<span class="artifact-pill" title="\${escapeHtml(artifact.path)}">\${escapeHtml(artifact.name)}</span>\`).join("") : "<span class=\\"empty\\">No artifact events in this run.</span>"}
                </div>
              </div>
            </div>
            <div>
              <h2>Agent Evidence</h2>
              <table class="agent-table">
                <thead><tr><th>Agent</th><th>Status</th><th>Seq Span</th><th>Time</th><th>Evidence</th><th>Final Preview</th></tr></thead>
                <tbody>
                  \${run.agents.map((agent) => \`
                    <tr>
                      <td><code>\${escapeHtml(agent.label)}</code><div class="hint">\${escapeHtml(agent.taskId)} · invocation \${agent.invocation}</div></td>
                      <td><span class="badge \${agent.status === "cached" ? "cache" : agent.status === "failed" ? "fail" : run.adapter !== "mock" ? "real" : ""}">\${escapeHtml(agent.status)}</span></td>
                      <td>\${agent.startSeq} → \${agent.endSeq}</td>
                      <td>\${agentDurationLabel(agent)}</td>
                      <td>\${agent.toolCalls} tools · \${agent.rawEvents} raw · \${agent.rawText} stderr/stdout · \${agent.filesChanged} files · \${formatNumber(agent.tokens)} tokens</td>
                      <td>\${escapeHtml(agent.finalPreview || "")}</td>
                    </tr>
                  \`).join("")}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      \`;
    }

    function renderProductHero(run) {
      const product = run.product || {};
      return \`
        <div class="product-hero">
          <div class="product-title">
            <span class="status-pill \${escapeHtml(product.status || "inconclusive")}">\${escapeHtml(product.status || "inconclusive")}</span>
            <h2>\${escapeHtml(product.headline || run.harness)}</h2>
            <p class="subhead">\${escapeHtml(product.subhead || run.finalPreview || "")}</p>
            <div class="run-meta">
              <span>\${formatDuration(run.durationMs)}</span>
              <span>\${formatNumber(run.totalTokens)} tokens</span>
              <span>\${run.agentCompletions} completed agent lane(s)</span>
              <span class="badge \${run.adapter !== "mock" ? "real" : ""}">\${escapeHtml(run.adapter)}</span>
            </div>
          </div>
          <div class="product-metrics">
            \${(product.metrics || []).map(renderProductMetric).join("")}
          </div>
        </div>
      \`;
    }

    function renderProductMetric(metric) {
      return \`
        <div class="product-metric \${escapeHtml(metric.tone || "neutral")}">
          <div class="label">\${escapeHtml(metric.label)}</div>
          <strong>\${escapeHtml(metric.value)}</strong>
          <div class="hint">\${escapeHtml(metric.hint)}</div>
        </div>
      \`;
    }

    function renderCaseFile(run) {
      const product = run.product || {};
      const cards = product.decisionCards || [];
      const accepted = cards.filter((card) => card.status === "accepted").length;
      const firstMetric = (product.metrics || [])[0];
      const outcome = product.headline || (firstMetric ? firstMetric.label + " " + firstMetric.value : run.finalPreview || run.harness);
      const diagnostics = run.debug && run.debug.diagnostics ? run.debug.diagnostics.length : 0;
      return \`
        <section class="case-file" aria-label="Run Case File">
          <h2>Run Case File</h2>
          <div class="case-steps">
            <div class="case-step"><strong>Outcome</strong><span>\${escapeHtml(outcome)}</span></div>
            <div class="case-step"><strong>Decision</strong><span>\${accepted} accepted / \${cards.length} total decision round\${cards.length === 1 ? "" : "s"}</span></div>
            <div class="case-step"><strong>Evidence</strong><span>\${escapeHtml(run.adapter)} · <code>\${escapeHtml(run.runId)}</code> · \${run.artifacts} artifact\${run.artifacts === 1 ? "" : "s"} · \${run.agentCompletions} agent\${run.agentCompletions === 1 ? "" : "s"} · \${run.rawAdapterEvents} raw event\${run.rawAdapterEvents === 1 ? "" : "s"} · \${run.cacheHits} cache hit\${run.cacheHits === 1 ? "" : "s"}</span></div>
            <div class="case-step"><strong>Debug</strong><span>\${diagnostics} diagnostic\${diagnostics === 1 ? "" : "s"}; diagnostics, technical trace, and All Runs & Telemetry are below and collapsed.</span></div>
          </div>
        </section>
      \`;
    }

    function renderDecisionBoard(run) {
      const product = run.product || {};
      const cards = product.decisionCards || [];
      const accepted = cards.filter((c) => c.status === "accepted").length;
      const summary = cards.length > 0
        ? (accepted + " of " + cards.length + " " + (cards.length === 1 ? "round" : "rounds") + " accepted")
        : "";
      return \`
        <div class="decision-board">
          <div>
            <h2>Decision Loop\${summary ? " <span class=\\"hint\\">· " + summary + "</span>" : ""}</h2>
            \${renderDecisionSequence(run)}
            <div class="decision-cards">
              \${cards.length ? cards.map(renderDecisionCard).join("") : "<p class=\\"empty\\">No product-level decisions were extracted for this run.</p>"}
            </div>
          </div>
          <div class="next-action">
            <strong>Next action</strong>
            <div>\${escapeHtml(product.nextAction || "Open the technical trace if you need event-level evidence.")}</div>
          </div>
        </div>
      \`;
    }

    function renderDecisionCard(card) {
      return \`
        <div class="decision-card \${escapeHtml(card.status || "neutral")}">
          <h3>\${escapeHtml(card.title)}</h3>
          <div class="decision-meta">\${escapeHtml(card.metric)}</div>
          <div class="hint">\${escapeHtml(card.detail)}</div>
        </div>
      \`;
    }

    function renderDecisionSequence(run) {
      const product = run.product || {};
      const cards = product.decisionCards || [];
      if (!cards.length) return "";
      const parts = cards.map((card, idx) => {
        const icon = card.status === "accepted" ? "✓" : card.status === "rejected" ? "✗" : "–";
        return '<span class="seq-badge ' + escapeHtml(card.status) + '" title="' + escapeHtml(card.title) + '">' + (idx + 1) + ' ' + icon + '</span>';
      });
      return '<div class="decision-sequence">' + parts.join('<span class="seq-sep">→</span>') + '</div>';
    }

    function renderDoctorSection(run) {
      if (!run.debug) return "";
      const checkCount = (run.debug.diagnostics || []).length;
      return '<details class="trace-details"><summary>Runtime Diagnostics <span class="hint">(' + checkCount + ' check' + (checkCount === 1 ? "" : "s") + ')</span></summary><div class="trace-inner">' + renderDoctor(run.debug) + '</div></details>';
    }

    function renderWorkflowEvidence(run) {
      const isReal = run.adapter !== "mock";
      const cacheNote = run.cacheHits > 0 ? (", " + run.cacheHits + " cached") : "";
      return \`
        <div class="workflow-evidence">
          <span class="evidence-label">Provenance</span>
          <span class="evidence-badge \${isReal ? "real" : "mock"}">\${escapeHtml(run.adapter)} · <code>\${escapeHtml(run.runId)}</code></span>
          <span class="evidence-badge">\${run.artifacts} artifact\${run.artifacts === 1 ? "" : "s"} · \${run.rawAdapterEvents} raw event\${run.rawAdapterEvents === 1 ? "" : "s"}</span>
          <span class="evidence-badge">\${run.agentCompletions} agent\${run.agentCompletions === 1 ? "" : "s"} completed\${cacheNote}</span>
        </div>
      \`;
    }

    function renderRunTrace(run) {
      const phases = buildTracePhases(run);
      const failed = run.agents.filter((agent) => agent.status === "failed").length;
      const cached = run.agents.filter((agent) => agent.status === "cached").length;
      const completed = run.agents.filter((agent) => agent.status === "completed").length;
      return \`
        <section class="run-trace" aria-label="Run Trace">
          <div class="run-trace-head">
            <div class="run-trace-title">
              <h2>Run Trace</h2>
              <div class="run-trace-meta">
                <span><code>\${escapeHtml(run.runId)}</code></span>
                <span>\${escapeHtml(run.status)}</span>
                <span>\${formatDuration(run.durationMs)}</span>
                <span>\${run.phases.length || phases.length} phase\${(run.phases.length || phases.length) === 1 ? "" : "s"}</span>
              </div>
            </div>
            <span class="status-pill \${escapeHtml(run.product.status || run.status)}">\${escapeHtml(run.product.status || run.status)}</span>
          </div>
          <div class="trace-flow" aria-label="Execution summary">
            <div class="trace-flow-item"><strong>Start</strong><span>\${escapeHtml(run.startedAt)}</span></div>
            <div class="trace-flow-item"><strong>Workers</strong><span>\${completed} completed · \${cached} cached · \${failed} failed</span></div>
            <div class="trace-flow-item"><strong>Evidence</strong><span>\${run.rawAdapterEvents} raw events · \${run.artifacts} artifacts</span></div>
            <div class="trace-flow-item"><strong>Finish</strong><span>\${escapeHtml(run.completedAt)}</span></div>
          </div>
          <div class="trace-phase-list">
            \${phases.map((phase, index) => renderTracePhase(phase, index)).join("")}
          </div>
        </section>
      \`;
    }

    function buildTracePhases(run) {
      const markers = run.phaseMarkers.length
        ? run.phaseMarkers
        : [{ name: "Execution", seq: 1, time: run.startedAt, invocation: 1 }];
      return markers.map((phase, index) => {
        const next = markers.slice(index + 1).find((item) => item.invocation === phase.invocation);
        const endSeq = next ? next.seq - 1 : run.maxSeq;
        const agents = run.agents.filter((agent) => agent.invocation === phase.invocation && agent.startSeq >= phase.seq && agent.startSeq <= endSeq);
        const artifacts = (run.artifactRefs || []).filter((artifact) => artifact.invocation === phase.invocation && artifact.seq >= phase.seq && artifact.seq <= endSeq);
        const failed = agents.some((agent) => agent.status === "failed");
        const running = agents.some((agent) => agent.status === "running");
        const cached = agents.length > 0 && agents.every((agent) => agent.status === "cached");
        const status = failed ? "failed" : running ? "running" : cached ? "cached" : "completed";
        return { ...phase, endSeq, agents, artifacts, status };
      });
    }

    function renderTracePhase(phase, index) {
      const duplicateHint = phase.invocation > 1 ? " · replay " + phase.invocation : "";
      const steps = [
        ...phase.agents.map((agent) => ({ kind: "agent", seq: agent.startSeq, value: agent })),
        ...phase.artifacts.map((artifact) => ({ kind: "artifact", seq: artifact.seq, value: artifact })),
      ].sort((a, b) => a.seq - b.seq);
      const stepRows = steps.length
        ? steps.map(renderTraceStep).join("")
        : '<div class="trace-step"><div class="trace-step-name">No worker step</div><div class="trace-step-evidence">phase marker only</div><span class="badge">empty</span></div>';
      return \`
        <article class="trace-phase-card \${escapeHtml(phase.status)}">
          <div class="trace-phase-index">\${index + 1}</div>
          <div class="trace-phase-main">
            <div class="trace-phase-head">
              <h3>\${escapeHtml(phase.name)}\${duplicateHint}</h3>
              <span class="badge \${phase.status === "failed" ? "fail" : phase.status === "cached" ? "cache" : ""}">\${escapeHtml(phase.status)}</span>
            </div>
            <div class="trace-phase-stats">
              <span>seq \${phase.seq}–\${phase.endSeq}</span>
              <span>\${phase.agents.length} agent\${phase.agents.length === 1 ? "" : "s"}</span>
              <span>\${phase.artifacts.length} artifact\${phase.artifacts.length === 1 ? "" : "s"}</span>
            </div>
            <div class="trace-step-list">\${stepRows}</div>
          </div>
        </article>
      \`;
    }

    function renderTraceStep(step) {
      if (step.kind === "artifact") {
        const artifact = step.value;
        return \`
          <div class="trace-step">
            <div>
              <div class="trace-step-kind">Artifact</div>
              <div class="trace-step-name" title="\${escapeHtml(artifact.path)}">\${escapeHtml(artifact.name)}</div>
            </div>
            <div class="trace-step-evidence">seq \${artifact.seq} · durable output</div>
            <span class="badge cache">artifact</span>
          </div>
        \`;
      }

      const agent = step.value;
      const badgeClass = agent.status === "cached" ? "cache" : agent.status === "failed" ? "fail" : "";
      return \`
        <div class="trace-step">
          <div>
            <div class="trace-step-kind">Agent</div>
            <div class="trace-step-name" title="\${escapeHtml(agent.label)}">\${escapeHtml(agent.label)}</div>
          </div>
          <div class="trace-step-evidence">\${agentDurationLabel(agent)} · \${agent.rawEvents} raw · \${agent.toolCalls} tools · \${formatNumber(agent.tokens)} tokens</div>
          <span class="badge \${badgeClass}">\${escapeHtml(agent.status)}</span>
        </div>
      \`;
    }

    function renderDoctor(debug) {
      if (!debug) return "";
      return \`
        <div class="doctor">
          <h2>Runtime Doctor</h2>
          <div class="doctor-headline">\${escapeHtml(debug.headline)}</div>
          <div class="doctor-grid">
            <div>
              <h3>Facts</h3>
              <ul class="doctor-list">
                \${debug.facts.map((fact) => \`<li>\${escapeHtml(fact)}</li>\`).join("")}
              </ul>
            </div>
            <div>
              <h3>Diagnostics</h3>
              \${debug.diagnostics.map((diagnostic) => diagnosticCard(diagnostic)).join("")}
            </div>
            <div>
              <h3>Next Steps</h3>
              <ul class="doctor-list">
                \${debug.nextSteps.map((step) => \`<li>\${escapeHtml(step)}</li>\`).join("")}
              </ul>
            </div>
          </div>
        </div>
      \`;
    }

    function diagnosticCard(diagnostic) {
      const evidence = diagnostic.evidence?.length
        ? \`<div class="hint">\${diagnostic.evidence.slice(0, 3).map((item) => escapeHtml(item)).join(" · ")}</div>\`
        : "";
      return \`
        <div class="diagnostic \${escapeHtml(diagnostic.severity)}">
          <div class="diagnostic-title"><span class="severity \${escapeHtml(diagnostic.severity)}">\${escapeHtml(diagnostic.severity)}</span>\${escapeHtml(diagnostic.title)}</div>
          <div class="hint">\${escapeHtml(diagnostic.detail)}</div>
          \${evidence}
        </div>
      \`;
    }

    function phaseMark(phase, index, run) {
      const firstIndex = run.phaseMarkers.findIndex((item) => item.name === phase.name);
      const label = firstIndex === index ? \`<span>\${escapeHtml(phase.name)}</span>\` : "";
      return \`<span class="phase-mark \${pct(phase.seq, run.maxSeq) > 84 ? "right" : ""}" style="left:\${pct(phase.seq, run.maxSeq)}%" title="\${escapeHtml(phase.name)} at seq \${phase.seq}, invocation \${phase.invocation}">\${label}</span>\`;
    }

    function agentDurationLabel(agent) {
      return agent.status === "cached" ? "cache replay" : formatDuration(agent.durationMs);
    }

    function agentRow(agent, run) {
      const left = pct(agent.startSeq, run.maxSeq);
      const right = pct(agent.endSeq, run.maxSeq);
      const width = Math.max(1.5, right - left);
      const dots = run.eventMarkers
        .filter((marker) => marker.taskId === agent.taskId && marker.invocation === agent.invocation && marker.kind !== "agent_start" && marker.kind !== "agent_done")
        .map((marker) => eventDot(marker, run.maxSeq))
        .join("");
      return \`
        <div class="agent-row">
          <div class="lane-label">
            <code>\${escapeHtml(agent.label)}</code>
            <span class="hint">\${escapeHtml(agent.status)} · invocation \${agent.invocation} · \${agentDurationLabel(agent)}</span>
          </div>
          <div class="rail">
            <span class="agent-span \${escapeHtml(agent.status)}" style="left:\${left}%;width:\${width}%" title="\${escapeHtml(agent.label)}: seq \${agent.startSeq} to \${agent.endSeq}"></span>
            \${dots}
          </div>
        </div>
      \`;
    }

    function eventDot(marker, maxSeq) {
      return \`<span class="event-dot \${marker.kind}" style="left:\${pct(marker.seq, maxSeq)}%" title="\${escapeHtml(marker.label)} · seq \${marker.seq}"></span>\`;
    }

    activate(selected, false);
    if (location.protocol !== "file:") {
      window.setInterval(refreshReport, 1500);
    }
  </script>
</body>
</html>`;
}

function metric(label: string, value: string | number, hint: string): string {
  return `<div class="metric"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(String(value))}</div><div class="hint">${escapeHtml(hint)}</div></div>`;
}

function overviewRow(run: WorkflowRunInsight, maxDuration: number): string {
  const width = Math.max(2, Math.round((run.durationMs / Math.max(1, maxDuration)) * 100));
  const real = run.adapter !== "mock";
  const phaseDots = run.phaseMarkers
    .map((phase) => `<span class="overview-dot" style="left:${pct(phase.seq, run.maxSeq)}%" title="${escapeHtml(phase.name)}"></span>`)
    .join("");
  return `<div class="overview-row">
    <div>
      <strong>${escapeHtml(run.harness)}</strong>
      <div class="hint"><code>${escapeHtml(run.runId)}</code></div>
    </div>
    <div class="overview-track">
      <div class="overview-fill ${real ? "real" : ""}" style="width:${width}%"></div>
      ${phaseDots}
    </div>
    <div><span class="badge ${real ? "real" : ""}">${escapeHtml(run.adapter)}</span></div>
  </div>`;
}

function runButton(run: WorkflowRunInsight): string {
  const real = run.adapter !== "mock";
  const primaryMetric = run.product.metrics[0];
  return `<button class="run-button" type="button" data-run-id="${escapeHtml(run.runId)}" data-status="${escapeHtml(run.product.status)}" aria-selected="false">
    <div class="run-heading">
      <div>
        <h3>${escapeHtml(run.harness)}</h3>
        <div class="hint"><code>${escapeHtml(run.runId)}</code></div>
      </div>
      <span class="status-pill ${escapeHtml(run.product.status)}">${escapeHtml(run.product.status)}</span>
    </div>
    <div class="run-outcome">${escapeHtml(run.product.headline)}</div>
    <div class="run-meta">
      <span>${primaryMetric ? `${escapeHtml(primaryMetric.label)} ${escapeHtml(primaryMetric.value)}` : `${run.agentCompletions} agents`}</span>
      <span>${formatDuration(run.durationMs)}</span>
      <span class="badge ${real ? "real" : ""}">${escapeHtml(run.adapter)}</span>
    </div>
  </button>`;
}

function renderSelectedRun(run: WorkflowRunInsight): string {
  const isReal = run.adapter !== "mock";
  const cards = run.product.decisionCards;
  const accepted = cards.filter((c) => c.status === "accepted").length;
  const acceptanceSummary = cards.length > 0
    ? `${accepted} of ${cards.length} ${cards.length === 1 ? "round" : "rounds"} accepted`
    : "";
  const sequenceParts = cards.map((card, idx) => {
    const icon = card.status === "accepted" ? "✓" : card.status === "rejected" ? "✗" : "–";
    return `<span class="seq-badge ${escapeHtml(card.status)}" title="${escapeHtml(card.title)}">${idx + 1} ${icon}</span>`;
  });
  const cacheNote = run.cacheHits > 0 ? `, ${run.cacheHits} cached` : "";
  return `<div class="product-hero">
    <div class="product-title">
      <span class="status-pill ${escapeHtml(run.product.status)}">${escapeHtml(run.product.status)}</span>
      <h2>${escapeHtml(run.product.headline)}</h2>
      <p class="subhead">${escapeHtml(run.product.subhead)}</p>
      <div class="run-meta">
        <span>${formatDuration(run.durationMs)}</span>
        <span>${run.totalTokens} tokens</span>
        <span>${run.agentCompletions} completed agent lane(s)</span>
        <span class="badge ${isReal ? "real" : ""}">${escapeHtml(run.adapter)}</span>
      </div>
    </div>
    <div class="product-metrics">
      ${run.product.metrics.map((item) => `<div class="product-metric ${escapeHtml(item.tone)}"><div class="label">${escapeHtml(item.label)}</div><strong>${escapeHtml(item.value)}</strong><div class="hint">${escapeHtml(item.hint)}</div></div>`).join("")}
    </div>
  </div>
  ${renderCaseFile(run)}
  <div class="decision-board">
    <div>
      <h2>Decision Loop${acceptanceSummary ? ` <span class="hint">· ${escapeHtml(acceptanceSummary)}</span>` : ""}</h2>
      ${sequenceParts.length > 0 ? `<div class="decision-sequence">${sequenceParts.join('<span class="seq-sep">→</span>')}</div>` : ""}
      <div class="decision-cards">
        ${cards.length ? cards.map((card) => `<div class="decision-card ${escapeHtml(card.status)}"><h3>${escapeHtml(card.title)}</h3><div class="decision-meta">${escapeHtml(card.metric)}</div><div class="hint">${escapeHtml(card.detail)}</div></div>`).join("") : `<p class="empty">No product-level decisions were extracted for this run.</p>`}
      </div>
    </div>
    <div class="next-action">
      <strong>Next action</strong>
      <div>${escapeHtml(run.product.nextAction)}</div>
    </div>
  </div>
  <div class="workflow-evidence">
    <span class="evidence-label">Provenance</span>
    <span class="evidence-badge ${isReal ? "real" : "mock"}">${escapeHtml(run.adapter)} · <code>${escapeHtml(run.runId)}</code></span>
    <span class="evidence-badge">${run.artifacts} artifact${run.artifacts === 1 ? "" : "s"} · ${run.rawAdapterEvents} raw event${run.rawAdapterEvents === 1 ? "" : "s"}</span>
    <span class="evidence-badge">${run.agentCompletions} agent${run.agentCompletions === 1 ? "" : "s"} completed${cacheNote}</span>
  </div>
  ${renderRunTrace(run)}
  <p class="empty">Loading interactive runtime view...</p>`;
}

function renderRunTrace(run: WorkflowRunInsight): string {
  const phases = buildTracePhases(run);
  const failed = run.agents.filter((agent) => agent.status === "failed").length;
  const cached = run.agents.filter((agent) => agent.status === "cached").length;
  const completed = run.agents.filter((agent) => agent.status === "completed").length;
  return `<section class="run-trace" aria-label="Run Trace">
    <div class="run-trace-head">
      <div class="run-trace-title">
        <h2>Run Trace</h2>
        <div class="run-trace-meta">
          <span><code>${escapeHtml(run.runId)}</code></span>
          <span>${escapeHtml(run.status)}</span>
          <span>${formatDuration(run.durationMs)}</span>
          <span>${run.phases.length || phases.length} phase${(run.phases.length || phases.length) === 1 ? "" : "s"}</span>
        </div>
      </div>
      <span class="status-pill ${escapeHtml(run.product.status || run.status)}">${escapeHtml(run.product.status || run.status)}</span>
    </div>
    <div class="trace-flow" aria-label="Execution summary">
      <div class="trace-flow-item"><strong>Start</strong><span>${escapeHtml(run.startedAt)}</span></div>
      <div class="trace-flow-item"><strong>Workers</strong><span>${completed} completed · ${cached} cached · ${failed} failed</span></div>
      <div class="trace-flow-item"><strong>Evidence</strong><span>${run.rawAdapterEvents} raw events · ${run.artifacts} artifacts</span></div>
      <div class="trace-flow-item"><strong>Finish</strong><span>${escapeHtml(run.completedAt)}</span></div>
    </div>
    <div class="trace-phase-list">
      ${phases.map((phase, index) => renderTracePhase(phase, index)).join("")}
    </div>
  </section>`;
}

function buildTracePhases(run: WorkflowRunInsight): Array<WorkflowPhaseMarker & {
  endSeq: number;
  agents: WorkflowAgentSpan[];
  artifacts: WorkflowArtifactRef[];
  status: "completed" | "failed" | "cached" | "running";
}> {
  const markers = run.phaseMarkers.length
    ? run.phaseMarkers
    : [{ name: "Execution", seq: 1, time: run.startedAt, invocation: 1 }];

  return markers.map((phase, index) => {
    const next = markers.slice(index + 1).find((item) => item.invocation === phase.invocation);
    const endSeq = next ? next.seq - 1 : run.maxSeq;
    const agents = run.agents.filter((agent) => agent.invocation === phase.invocation && agent.startSeq >= phase.seq && agent.startSeq <= endSeq);
    const artifacts = run.artifactRefs.filter((artifact) => artifact.invocation === phase.invocation && artifact.seq >= phase.seq && artifact.seq <= endSeq);
    const failed = agents.some((agent) => agent.status === "failed");
    const running = agents.some((agent) => agent.status === "running");
    const cached = agents.length > 0 && agents.every((agent) => agent.status === "cached");
    const status = failed ? "failed" : running ? "running" : cached ? "cached" : "completed";
    return { ...phase, endSeq, agents, artifacts, status };
  });
}

function renderTracePhase(
  phase: ReturnType<typeof buildTracePhases>[number],
  index: number,
): string {
  const duplicateHint = phase.invocation > 1 ? ` · replay ${phase.invocation}` : "";
  const steps = [
    ...phase.agents.map((agent) => ({ kind: "agent" as const, seq: agent.startSeq, value: agent })),
    ...phase.artifacts.map((artifact) => ({ kind: "artifact" as const, seq: artifact.seq, value: artifact })),
  ].sort((a, b) => a.seq - b.seq);
  const stepRows = steps.length
    ? steps.map(renderTraceStep).join("")
    : '<div class="trace-step"><div class="trace-step-name">No worker step</div><div class="trace-step-evidence">phase marker only</div><span class="badge">empty</span></div>';
  return `<article class="trace-phase-card ${escapeHtml(phase.status)}">
    <div class="trace-phase-index">${index + 1}</div>
    <div class="trace-phase-main">
      <div class="trace-phase-head">
        <h3>${escapeHtml(phase.name)}${duplicateHint}</h3>
        <span class="badge ${phase.status === "failed" ? "fail" : phase.status === "cached" ? "cache" : ""}">${escapeHtml(phase.status)}</span>
      </div>
      <div class="trace-phase-stats">
        <span>seq ${phase.seq}-${phase.endSeq}</span>
        <span>${phase.agents.length} agent${phase.agents.length === 1 ? "" : "s"}</span>
        <span>${phase.artifacts.length} artifact${phase.artifacts.length === 1 ? "" : "s"}</span>
      </div>
      <div class="trace-step-list">${stepRows}</div>
    </div>
  </article>`;
}

function renderTraceStep(step: TraceStep): string {
  if (step.kind === "artifact") {
    const artifact = step.value;
    return `<div class="trace-step">
      <div>
        <div class="trace-step-kind">Artifact</div>
        <div class="trace-step-name" title="${escapeHtml(artifact.path)}">${escapeHtml(artifact.name)}</div>
      </div>
      <div class="trace-step-evidence">seq ${artifact.seq} · durable output</div>
      <span class="badge cache">artifact</span>
    </div>`;
  }

  const agent = step.value;
  const badgeClass = agent.status === "cached" ? "cache" : agent.status === "failed" ? "fail" : "";
  const duration = agent.status === "cached" ? "cache replay" : formatDuration(agent.durationMs);
  return `<div class="trace-step">
    <div>
      <div class="trace-step-kind">Agent</div>
      <div class="trace-step-name" title="${escapeHtml(agent.label)}">${escapeHtml(agent.label)}</div>
    </div>
    <div class="trace-step-evidence">${duration} · ${agent.rawEvents} raw · ${agent.toolCalls} tools · ${formatNumber(agent.tokens)} tokens</div>
    <span class="badge ${badgeClass}">${escapeHtml(agent.status)}</span>
  </div>`;
}

function renderCaseFile(run: WorkflowRunInsight): string {
  const cards = run.product.decisionCards;
  const accepted = cards.filter((card) => card.status === "accepted").length;
  const firstMetric = run.product.metrics[0];
  const outcome = run.product.headline || (firstMetric ? `${firstMetric.label} ${firstMetric.value}` : run.finalPreview || run.harness);
  const diagnostics = run.debug.diagnostics.length;
  return `<section class="case-file" aria-label="Run Case File">
    <h2>Run Case File</h2>
    <div class="case-steps">
      <div class="case-step"><strong>Outcome</strong><span>${escapeHtml(outcome)}</span></div>
      <div class="case-step"><strong>Decision</strong><span>${accepted} accepted / ${cards.length} total decision round${cards.length === 1 ? "" : "s"}</span></div>
      <div class="case-step"><strong>Evidence</strong><span>${escapeHtml(run.adapter)} · <code>${escapeHtml(run.runId)}</code> · ${run.artifacts} artifact${run.artifacts === 1 ? "" : "s"} · ${run.agentCompletions} agent${run.agentCompletions === 1 ? "" : "s"} · ${run.rawAdapterEvents} raw event${run.rawAdapterEvents === 1 ? "" : "s"} · ${run.cacheHits} cache hit${run.cacheHits === 1 ? "" : "s"}</span></div>
      <div class="case-step"><strong>Debug</strong><span>${diagnostics} diagnostic${diagnostics === 1 ? "" : "s"}; diagnostics, technical trace, and All Runs & Telemetry are below and collapsed.</span></div>
    </div>
  </section>`;
}

function metricBar(label: string, value: number, max: number, tone = "blue"): string {
  const width = Math.max(3, Math.round((value / Math.max(1, max)) * 100));
  return `<div class="micro-row"><div><code>${escapeHtml(label)}</code></div><div class="track"><div class="fill ${tone}" style="width:${width}%"></div></div><div>${value}</div></div>`;
}

function selectDefaultRun(runs: WorkflowRunInsight[]): WorkflowRunInsight | undefined {
  return [...runs].sort((a, b) => runEvidenceScore(b) - runEvidenceScore(a))[0];
}

function runEvidenceScore(run: WorkflowRunInsight): number {
  const realAdapterBonus = run.adapter === "mock" ? 0 : 500;
  const productFocusBonus = run.product.kind === "autoresearch" && run.adapter !== "mock" ? 4000 : 0;
  const cacheReplayPenalty = Math.min(2500, run.cachedAgents * 20);
  return realAdapterBonus
    + productFocusBonus
    + run.rawAdapterEvents * 4
    + run.eventMarkers.length
    + run.agents.length * 20
    + run.artifactRefs.length * 30
    + Math.min(400, Math.round(run.totalTokens / 1000))
    - cacheReplayPenalty;
}

function pct(seq: number, maxSeq: number): number {
  return Math.max(0, Math.min(100, ((seq - 1) / Math.max(1, maxSeq - 1)) * 100));
}

function buildRecommendations(
  runs: WorkflowRunInsight[],
  totals: WorkflowInsightsReport["totals"],
): string[] {
  const recommendations: string[] = [];
  const hasReal = runs.some((run) => run.adapter !== "mock");
  const hasMockReplay = runs.some((run) => run.cacheHits > 0);
  const hasRawEvents = runs.some((run) => run.rawAdapterEvents > 0);
  const hasParallelRun = runs.some((run) => run.agents.length >= 3);
  const hasArtifacts = totals.artifacts > 0;

  if (hasReal) {
    recommendations.push("Real-backend evidence exists; keep a separate real smoke so mock tests stay fast.");
  } else {
    recommendations.push("No real adapter runs found; add a credential-gated real smoke before trusting portability claims.");
  }

  if (hasMockReplay) {
    recommendations.push("Replay is visible in the timeline as cache hits; preserve cache-hit assertions in the deterministic test path.");
  } else {
    recommendations.push("No cache-hit run found; rerun a workflow with the same run id to prove replay behavior.");
  }

  if (hasParallelRun) {
    recommendations.push("Parallel fan-out is visible; use the agent lanes to check whether the harness is really coordinating workers.");
  }

  if (hasRawEvents) {
    recommendations.push("Raw adapter events are captured, so provider behavior can be audited after a workflow finishes.");
  }

  if (!hasArtifacts) {
    recommendations.push("No artifacts were emitted; workflows should leave durable outputs, not only final chat text.");
  }

  return recommendations;
}

async function findFiles(root: string, fileName: string): Promise<string[]> {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    return out;
  }

  for (const entry of entries) {
    const fullPath = path.join(root, entry);
    const info = await stat(fullPath);
    if (info.isDirectory()) {
      out.push(...await findFiles(fullPath, fileName));
    } else if (entry === fileName) {
      out.push(fullPath);
    }
  }
  return out;
}

async function countFiles(root: string): Promise<number> {
  try {
    const entries = await readdir(root);
    return entries.length;
  } catch {
    return 0;
  }
}

async function readArtifactPayloads(events: TimedWorkflowEvent[]): Promise<ArtifactPayload[]> {
  const refs = events.flatMap((entry) => entry.event.type === "artifact"
    ? [{ name: entry.event.name, path: entry.event.path }]
    : []);
  const payloads: ArtifactPayload[] = [];

  for (const ref of refs) {
    try {
      const text = await readFile(ref.path, "utf8");
      payloads.push({
        ...ref,
        data: ref.path.endsWith(".json") ? JSON.parse(text) : text,
      });
    } catch {
      // Missing artifact payloads are still represented by artifactRefs.
    }
  }

  return payloads;
}

function countEvents(events: TimedWorkflowEvent[], type: string): number {
  return events.filter((entry) => entry.event.type === type).length;
}

function inferAdapter(summary: Record<string, unknown>, events: TimedWorkflowEvent[]): string {
  const final = JSON.stringify(summary.final ?? "");
  if (events.some((entry) => entry.event.type === "adapter_raw_event")) return "codex-exec";
  if (final.includes("mock:")) return "mock";
  return "unknown";
}

function firstTime(events: TimedWorkflowEvent[]): string {
  return events[0]?.time ?? "";
}

function lastTime(events: TimedWorkflowEvent[]): string {
  return events[events.length - 1]?.time ?? firstTime(events);
}

function laterTime(left: string, right: string): string {
  if (!left) return right;
  if (!right) return left;
  return Date.parse(right) >= Date.parse(left) ? right : left;
}

function durationMs(start: string, end: string): number {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
  return Math.max(0, endMs - startMs);
}

function formatDuration(ms: number): string {
  if (ms === 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

function usageTokens(usage: Record<string, number> | undefined): number {
  if (!usage) return 0;
  return numberValue(usage.input_tokens) + numberValue(usage.output_tokens) + numberValue(usage.mockTokens);
}

function getRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function preview(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return text.length > 140 ? `${text.slice(0, 137)}...` : text;
}

function extractProposalTitle(value: string): string {
  const boldTitle = value.match(/\*\*Title:\*\*\s*([^\n]+)/);
  if (boldTitle?.[1]) return boldTitle[1].trim();
  const markdownHeading = value.match(/^#\s+(.+)$/m);
  if (markdownHeading?.[1]) return markdownHeading[1].trim();
  return preview(value).replace(/^["']|["']$/g, "");
}

function formatMetric(value: number): string {
  if (!Number.isFinite(value)) return "0.0000";
  return value.toFixed(4);
}

function formatCompact(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value || 0);
}

function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

function escapeScriptJson(value: string): string {
  return value
    .replace(/&/g, "\\u0026")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
