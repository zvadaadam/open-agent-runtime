import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import type {
  TimedWorkflowEvent,
  WorkflowInsightsOptions,
  WorkflowInsightsReport,
  WorkflowRunInsight,
} from "@zvadaadam/agent-workflow-core";
import { readJsonl } from "@zvadaadam/agent-workflow-runtime";

import { diagnoseRun } from "./diagnostics.js";
import { durationMs, projectRunEvents } from "./event-projection.js";
import { buildProductView, type ArtifactPayload } from "./product-view.js";
import { getRecord, numberValue, previewValue, stringValue } from "./run-values.js";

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
    runs.push(toRunInsight(runDir, summary, events, journal.length, artifactCount, artifactPayloads, new Date().toISOString()));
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
  generatedAt: string,
): WorkflowRunInsight {
  const harness = getRecord(summary.harness);
  const adapter = getRecord(summary.adapter);
  const final = summary.final;
  const eventProjection = projectRunEvents(events);
  const startedAt = firstTime(events);
  const explicitStatus = stringValue(summary.status, "");
  const hasFinal = summary.final !== null && summary.final !== undefined;
  const failed = explicitStatus === "failed" || eventProjection.hasTaskFailure;
  const completed = explicitStatus === "completed"
    || events.some((entry) => entry.event.type === "workflow_completed")
    || (explicitStatus === "" && hasFinal);
  const status = failed ? "failed" : completed ? "completed" : "running";
  const completedAt = status === "running" ? generatedAt : lastTime(events);

  const run: Omit<WorkflowRunInsight, "debug" | "product"> = {
    runId: stringValue(summary.runId, path.basename(runDir)),
    runDir,
    status,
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
    phases: eventProjection.phases,
    phaseMarkers: eventProjection.phaseMarkers,
    agents: eventProjection.agents,
    eventMarkers: eventProjection.eventMarkers,
    eventCounts: eventProjection.eventCounts,
    agentStarts: eventProjection.agentStarts,
    agentCompletions: eventProjection.agentCompletions,
    cachedAgents: eventProjection.cachedAgents,
    rawAdapterEvents: eventProjection.rawAdapterEvents,
    artifacts,
    artifactRefs: eventProjection.artifactRefs,
    totalTokens: eventProjection.totalTokens,
    finalPreview: previewValue(final),
  };

  return {
    ...run,
    debug: diagnoseRun(run),
    product: buildProductView(run, artifactPayloads),
  };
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

function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}
