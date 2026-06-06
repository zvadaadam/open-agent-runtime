import type { WorkflowProductView, WorkflowRunInsight } from "@zvadaadam/agent-workflow-core";

import { getRecord, isRecord, numberValue, previewValue, stringValue } from "./run-values.js";

export interface ArtifactPayload {
  name: string;
  path: string;
  data: unknown;
}

type ProductRun = Omit<WorkflowRunInsight, "debug" | "product">;

export function buildProductView(
  run: ProductRun,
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
  run: ProductRun,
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
  run: ProductRun,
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
      { title: "Product Lead", status: "accepted", metric: "Outcome first", detail: previewValue(payload.product) },
      { title: "Design Lead", status: "accepted", metric: "Hierarchy", detail: previewValue(payload.design) },
      { title: "Technical Lead", status: "accepted", metric: "Implementation", detail: previewValue(payload.technical) },
    ],
    nextAction: "Implement the synthesized build brief, then validate the generated page with the browser and Runtime Doctor.",
  };
}

function buildGenericProductView(run: ProductRun): WorkflowProductView {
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
      ? "Keep this page open; the run console refreshes as new events arrive."
      : failed > 0 ? "Inspect failed agent lanes in the technical trace." : "Open technical trace only when you need event-level evidence.",
  };
}

function extractProposalTitle(value: string): string {
  const boldTitle = value.match(/\*\*Title:\*\*\s*([^\n]+)/);
  if (boldTitle?.[1]) return boldTitle[1].trim();
  const markdownHeading = value.match(/^#\s+(.+)$/m);
  if (markdownHeading?.[1]) return markdownHeading[1].trim();
  return previewValue(value).replace(/^["']|["']$/g, "");
}

function formatMetric(value: number): string {
  if (!Number.isFinite(value)) return "0.0000";
  return value.toFixed(4);
}

function formatCompact(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}
