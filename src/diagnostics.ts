import type { WorkflowInsightsReport, WorkflowRunInsight } from "./insights.js";

export type DiagnosticSeverity = "ok" | "info" | "warn" | "fail";

export interface WorkflowDiagnostic {
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
  evidence: string[];
}

export interface WorkflowRunDebug {
  headline: string;
  facts: string[];
  diagnostics: WorkflowDiagnostic[];
  nextSteps: string[];
}

type DiagnosableRun = Omit<WorkflowRunInsight, "debug" | "product"> | WorkflowRunInsight;

export function diagnoseRun(run: DiagnosableRun): WorkflowRunDebug {
  const invocations = maxInvocation(run);
  const liveAgents = run.agents.filter((agent) => agent.status === "completed");
  const cachedAgents = run.agents.filter((agent) => agent.status === "cached");
  const failedAgents = run.agents.filter((agent) => agent.status === "failed");
  const runningAgents = run.agents.filter((agent) => agent.status === "running");
  const toolCalls = sum(run.agents, (agent) => agent.toolCalls);
  const rawStreams = sum(run.agents, (agent) => agent.rawEvents + agent.rawText);
  const workflowStarts = run.eventMarkers.filter((marker) => marker.kind === "workflow" && marker.label.startsWith("workflow started")).length;
  const workflowCompletions = run.eventMarkers.filter((marker) => marker.kind === "workflow" && marker.label === "workflow completed").length;
  const diagnostics: WorkflowDiagnostic[] = [];

  diagnostics.push({
    severity: failedAgents.length > 0 ? "fail" : "ok",
    title: failedAgents.length > 0 ? "Agent failure present" : "No failed agents",
    detail: failedAgents.length > 0
      ? `${failedAgents.length} agent lane(s) ended in failure. Start with the failed rows in Agent Evidence.`
      : "Every observed agent lane is completed, cached, or still represented without a failure event.",
    evidence: failedAgents.map((agent) => `${agent.label} invocation ${agent.invocation}: ${agent.finalPreview}`),
  });

  if (runningAgents.length > 0) {
    diagnostics.push({
      severity: "warn",
      title: "Open agent span",
      detail: `${runningAgents.length} agent lane(s) have no completed, failed, or cached terminal event.`,
      evidence: runningAgents.map((agent) => `${agent.label} invocation ${agent.invocation} started at seq ${agent.startSeq}`),
    });
  }

  if (invocations > 1) {
    diagnostics.push({
      severity: "info",
      title: "Multiple invocations in one run directory",
      detail: `This event file contains ${invocations} workflow invocations. That usually means the same run id was reused, so the debugger splits repeated task ids into separate lanes.`,
      evidence: [`workflow_started=${workflowStarts}`, `workflow_completed=${workflowCompletions}`],
    });
  }

  if (cachedAgents.length > 0) {
    diagnostics.push({
      severity: "info",
      title: "Cache replay detected",
      detail: `${cachedAgents.length} agent lane(s) came from cache. Cached lanes are shown separately and their time column reads "cache replay" so they are not mistaken for live execution.`,
      evidence: cachedAgents.slice(0, 6).map((agent) => `${agent.label} invocation ${agent.invocation} cache hit at seq ${agent.startSeq}`),
    });
  }

  diagnostics.push({
    severity: run.artifacts > 0 ? "ok" : "warn",
    title: run.artifacts > 0 ? "Artifacts emitted" : "No artifacts emitted",
    detail: run.artifacts > 0
      ? `${run.artifacts} artifact file(s) were emitted, so the run left durable evidence beyond final chat text.`
      : "The workflow produced no artifact events. Debugging is harder when the only durable output is the final response.",
    evidence: run.artifactRefs.map((artifact) => artifact.name),
  });

  if (run.adapter !== "mock") {
    diagnostics.push({
      severity: run.rawAdapterEvents > 0 ? "ok" : "warn",
      title: run.rawAdapterEvents > 0 ? "Raw adapter evidence captured" : "Real adapter without raw events",
      detail: run.rawAdapterEvents > 0
        ? `${run.rawAdapterEvents} raw adapter event(s) were captured from ${run.adapter}.`
        : `The run used ${run.adapter}, but no raw adapter events were recorded. Provider debugging will be weaker.`,
      evidence: [`adapter=${run.adapter}`, `rawAdapterEvents=${run.rawAdapterEvents}`, `rawStreams=${rawStreams}`],
    });
  }

  if (run.agentStarts > 0 && run.agentCompletions === 0 && run.cachedAgents === 0) {
    diagnostics.push({
      severity: "warn",
      title: "Agents started but never resolved",
      detail: "The run has task_started events but no task_completed or task_cached events. Check timeout, adapter process exit, or event persistence.",
      evidence: [`agentStarts=${run.agentStarts}`, `agentCompletions=${run.agentCompletions}`, `cachedAgents=${run.cachedAgents}`],
    });
  }

  const facts = [
    `${invocations} invocation(s), ${run.events} event(s), max seq ${run.maxSeq}`,
    `${liveAgents.length} completed lane(s), ${cachedAgents.length} cache replay lane(s), ${failedAgents.length} failed lane(s)`,
    `${toolCalls} tool call(s), ${run.rawAdapterEvents} raw adapter event(s), ${run.totalTokens.toLocaleString()} reported token(s)`,
    `${run.artifacts} artifact file(s), ${run.phases.length} unique phase(s): ${run.phases.join(", ") || "none"}`,
  ];

  return {
    headline: headlineFor(run, invocations, liveAgents.length, cachedAgents.length, failedAgents.length),
    facts,
    diagnostics,
    nextSteps: nextStepsFor(run, invocations, cachedAgents.length, failedAgents.length, runningAgents.length),
  };
}

export function formatRunDebugReport(run: DiagnosableRun, report?: WorkflowInsightsReport): string {
  const debug = "debug" in run ? run.debug : diagnoseRun(run);
  const lines = [
    `Runtime Doctor: ${run.runId}`,
    `Harness: ${run.harness}`,
    `Adapter: ${run.adapter}`,
    `Run dir: ${run.runDir}`,
    "",
    debug.headline,
    "",
    "Facts:",
    ...debug.facts.map((fact) => `- ${fact}`),
    "",
    "Diagnostics:",
    ...debug.diagnostics.flatMap((diagnostic) => [
      `- [${diagnostic.severity.toUpperCase()}] ${diagnostic.title}`,
      `  ${diagnostic.detail}`,
      ...diagnostic.evidence.slice(0, 5).map((item) => `  evidence: ${item}`),
    ]),
    "",
    "Next steps:",
    ...debug.nextSteps.map((step) => `- ${step}`),
  ];

  if (report) {
    lines.push("", `Report: ${report.totals.runs} run(s), ${report.totals.adapters} adapter(s), generated ${report.generatedAt}`);
  }

  return `${lines.join("\n")}\n`;
}

export function selectDebugRun(runs: DiagnosableRun[], requestedRunId?: string): DiagnosableRun | undefined {
  if (requestedRunId) return runs.find((run) => run.runId === requestedRunId);
  return [...runs].sort((a, b) => runDebugScore(b) - runDebugScore(a))[0];
}

function headlineFor(
  run: DiagnosableRun,
  invocations: number,
  completedAgents: number,
  cachedAgents: number,
  failedAgents: number,
): string {
  if (failedAgents > 0) {
    return `${run.harness} has ${failedAgents} failed agent lane(s); inspect failures first.`;
  }
  if (cachedAgents > 0 && completedAgents > 0) {
    return `${run.harness} shows live work plus cache replay across ${invocations} invocation(s).`;
  }
  if (cachedAgents > 0) {
    return `${run.harness} is mostly cache replay; change the run id or inputs for fresh execution.`;
  }
  if (run.adapter !== "mock") {
    return `${run.harness} ran on a real adapter with ${completedAgents} completed agent lane(s).`;
  }
  return `${run.harness} is a deterministic mock-backed workflow trace.`;
}

function nextStepsFor(
  run: DiagnosableRun,
  invocations: number,
  cachedAgents: number,
  failedAgents: number,
  runningAgents: number,
): string[] {
  const steps: string[] = [];

  if (failedAgents > 0) {
    steps.push("Open the failed agent rows first; compare their final preview against raw adapter/tool events around the same seq span.");
  }

  if (runningAgents > 0) {
    steps.push("Inspect the last events for each open lane; missing terminal events usually point to timeout or adapter stream parsing.");
  }

  if (cachedAgents > 0) {
    steps.push("For a fresh run, use a new run id or clear that run directory before executing the workflow again.");
  }

  if (invocations > 1) {
    steps.push("When comparing experiments, prefer unique run ids so each event file contains one invocation.");
  }

  if (run.artifacts === 0) {
    steps.push("Add ctx.artifact outputs for the final report or intermediate evidence so later debugging has durable files.");
  }

  if (run.adapter !== "mock" && run.rawAdapterEvents === 0) {
    steps.push("Check the adapter parser; real backends should preserve raw provider events for auditability.");
  }

  if (steps.length === 0) {
    steps.push("Trace looks structurally healthy; inspect the event composition and agent evidence for performance or quality questions.");
  }

  return steps;
}

function maxInvocation(run: DiagnosableRun): number {
  return Math.max(
    1,
    ...run.eventMarkers.map((marker) => marker.invocation),
    ...run.phaseMarkers.map((phase) => phase.invocation),
    ...run.agents.map((agent) => agent.invocation),
  );
}

function runDebugScore(run: DiagnosableRun): number {
  const failed = run.agents.filter((agent) => agent.status === "failed").length;
  const cached = run.agents.filter((agent) => agent.status === "cached").length;
  const realAdapterBonus = run.adapter === "mock" ? 0 : 500;
  return failed * 1000
    + realAdapterBonus
    + cached * 20
    + run.rawAdapterEvents * 4
    + run.eventMarkers.length
    + run.agents.length * 20
    + run.artifactRefs.length * 30
    + Math.round(run.totalTokens / 1000);
}

function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}
