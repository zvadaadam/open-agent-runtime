import { MarkerType, Position, type Edge, type Node } from "@xyflow/react";
import type { WorkflowAgentSpan, WorkflowPhaseMarker, WorkflowRunInsight } from "@zvadaadam/agent-workflow-core";

import { formatDuration, formatNumber } from "@/lib/format";

const PHASE_GAP = 300;
const AGENT_ROW_GAP = 164;
const AGENT_START_Y = 144;
const MAX_AGENT_GROUPS = 14;

export type WorkflowNodeKind = "start" | "phase" | "agent" | "cache" | "artifact" | "final";
export type WorkflowNodeStatus = "completed" | "failed" | "cached" | "running" | "neutral";

export interface WorkflowNodeMetric {
  label: string;
  value: string;
}

export interface WorkflowNodeData extends Record<string, unknown> {
  kind: WorkflowNodeKind;
  eyebrow: string;
  label: string;
  detail: string;
  status: WorkflowNodeStatus;
  metrics: WorkflowNodeMetric[];
}

export type WorkflowFlowNode = Node<WorkflowNodeData, "workflow">;
export type WorkflowFlowEdge = Edge;

export interface GraphElements {
  nodes: WorkflowFlowNode[];
  edges: WorkflowFlowEdge[];
  canvasHeight: number;
}

interface AgentGroup {
  phaseId: string;
  label: string;
  live: number;
  cached: number;
  failed: number;
  running: number;
  tokens: number;
  events: number;
  tools: number;
  durationMs: number;
}

interface LayoutPhase {
  id: string;
  name: string;
  seq: number;
}

export const defaultWorkflowEdgeOptions = {
  type: "smoothstep",
  markerEnd: {
    type: MarkerType.ArrowClosed,
    width: 16,
    height: 16,
    color: "var(--muted-foreground)",
  },
  style: {
    stroke: "var(--muted-foreground)",
    strokeWidth: 1.4,
  },
};

export const workflowFitViewOptions = {
  padding: 0.08,
  maxZoom: 1.18,
};

export class WorkflowGraphLayout {
  private readonly phases: LayoutPhase[];
  private readonly agentGroups: AgentGroup[];

  constructor(private readonly run: WorkflowRunInsight) {
    this.phases = normalizePhases(run);
    this.agentGroups = limitAgentGroups(summarizeAgentsByPhase(run.agents, this.phases, run.phaseMarkers), MAX_AGENT_GROUPS);
  }

  build(): GraphElements {
    const nodes: WorkflowFlowNode[] = [];
    const edges: WorkflowFlowEdge[] = [];
    const phaseIndexById = new Map(this.phases.map((phase, index) => [phase.id, index]));
    const phaseGroupCounts = new Map<string, number>();

    nodes.push(this.createStartNode());

    this.phases.forEach((phase, index) => {
      nodes.push(this.createPhaseNode(phase, index));
      edges.push(this.createEdge(index === 0 ? "start" : this.phases[index - 1]?.id ?? "start", phase.id, `phase-chain-${index}`));
    });

    for (const group of this.agentGroups) {
      const phaseIndex = phaseIndexById.get(group.phaseId) ?? 0;
      const row = phaseGroupCounts.get(group.phaseId) ?? 0;
      phaseGroupCounts.set(group.phaseId, row + 1);
      const nodeId = `agent-${group.phaseId}-${slug(group.label)}-${row}`;
      nodes.push(this.createAgentNode(group, nodeId, phaseIndex, row));
      edges.push(this.createEdge(group.phaseId, nodeId, `${group.phaseId}-${nodeId}`, group.running > 0));

      const nextPhase = this.phases[phaseIndex + 1];
      edges.push(this.createEdge(nodeId, nextPhase?.id ?? "final", `${nodeId}-${nextPhase?.id ?? "final"}`, group.running > 0));
    }

    const lastPhase = this.phases.at(-1)?.id ?? "start";
    if (this.run.artifacts > 0) {
      nodes.push(this.createArtifactNode());
      edges.push(this.createEdge(lastPhase, "artifacts", "last-phase-artifacts"));
      edges.push(this.createEdge("artifacts", "final", "artifacts-final"));
    } else {
      edges.push(this.createEdge(lastPhase, "final", "last-phase-final"));
    }

    nodes.push(this.createFinalNode());
    return { nodes, edges, canvasHeight: graphCanvasHeight(nodes) };
  }

  private createStartNode(): WorkflowFlowNode {
    return {
      id: "start",
      type: "workflow",
      position: { x: 0, y: 0 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        kind: "start",
        eyebrow: "Run",
        label: this.run.harness,
        detail: this.run.runId,
        status: this.run.status === "running" ? "running" : "neutral",
        metrics: [
          { label: "adapter", value: this.run.adapter },
          { label: "started", value: shortDate(this.run.startedAt) },
        ],
      },
    };
  }

  private createPhaseNode(phase: LayoutPhase, index: number): WorkflowFlowNode {
    return {
      id: phase.id,
      type: "workflow",
      position: { x: 280 + index * PHASE_GAP, y: 0 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        kind: "phase",
        eyebrow: `Phase ${index + 1}`,
        label: phase.name,
        detail: `seq ${phase.seq}`,
        status: "neutral",
        metrics: [{ label: "runtime", value: "ctx.phase" }],
      },
    };
  }

  private createAgentNode(group: AgentGroup, id: string, phaseIndex: number, row: number): WorkflowFlowNode {
    return {
      id,
      type: "workflow",
      position: {
        x: 280 + phaseIndex * PHASE_GAP,
        y: AGENT_START_Y + row * AGENT_ROW_GAP,
      },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        kind: group.live > 0 ? "agent" : "cache",
        eyebrow: group.live > 0 ? "Agent lane" : "Cache replay",
        label: group.label,
        detail: agentGroupDetail(group),
        status: groupStatus(group),
        metrics: [
          { label: "tokens", value: formatNumber(group.tokens) },
          { label: "events", value: formatNumber(group.events) },
          { label: "duration", value: formatDuration(group.durationMs) },
        ],
      },
    };
  }

  private createArtifactNode(): WorkflowFlowNode {
    const x = 280 + this.phases.length * PHASE_GAP;
    return {
      id: "artifacts",
      type: "workflow",
      position: { x, y: -118 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        kind: "artifact",
        eyebrow: "Artifacts",
        label: `${formatNumber(this.run.artifacts)} file${this.run.artifacts === 1 ? "" : "s"}`,
        detail: "durable evidence",
        status: "completed",
        metrics: [
          { label: "refs", value: formatNumber(this.run.artifactRefs.length) },
          { label: "journal", value: formatNumber(this.run.journalEntries) },
        ],
      },
    };
  }

  private createFinalNode(): WorkflowFlowNode {
    const x = 280 + this.phases.length * PHASE_GAP;
    return {
      id: "final",
      type: "workflow",
      position: { x, y: this.run.artifacts > 0 ? 44 : 0 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        kind: "final",
        eyebrow: "Final",
        label: this.run.product.status,
        detail: this.run.finalPreview || "result",
        status: this.run.status === "failed" ? "failed" : this.run.status === "running" ? "running" : "completed",
        metrics: [
          { label: "duration", value: formatDuration(this.run.durationMs) },
          { label: "tokens", value: formatNumber(this.run.totalTokens) },
        ],
      },
    };
  }

  private createEdge(source: string, target: string, id: string, animated = false): WorkflowFlowEdge {
    return {
      id,
      source,
      target,
      animated,
      focusable: false,
      ...(animated ? { className: "workflow-edge-running" } : {}),
    };
  }
}

export function workflowNodeColor(node: WorkflowFlowNode): string {
  if (node.data.status === "failed") return "var(--status-danger)";
  if (node.data.status === "running") return "var(--status-info)";

  switch (node.data.kind) {
    case "start":
      return "var(--muted-foreground)";
    case "phase":
      return "var(--status-warn)";
    case "cache":
      return "var(--status-tool)";
    case "agent":
      return "var(--status-info)";
    case "artifact":
      return "var(--status-good)";
    case "final":
      return "var(--status-good)";
  }
}

function normalizePhases(run: WorkflowRunInsight): LayoutPhase[] {
  const markers = run.phaseMarkers.length > 0
    ? run.phaseMarkers
    : run.phases.map((name, index) => ({ name, seq: index + 1, time: run.startedAt, invocation: 1 }));

  const seen = new Set<string>();
  const phases: LayoutPhase[] = [];

  for (const marker of [...markers].sort((left, right) => left.seq - right.seq)) {
    if (seen.has(marker.name)) continue;
    seen.add(marker.name);
    phases.push({
      id: `phase-${phases.length}-${slug(marker.name)}`,
      name: marker.name,
      seq: marker.seq,
    });
  }

  return phases.length > 0 ? phases : [{ id: "phase-run", name: "Run", seq: 1 }];
}

function summarizeAgentsByPhase(
  agents: WorkflowAgentSpan[],
  phases: LayoutPhase[],
  phaseMarkers: WorkflowPhaseMarker[],
): AgentGroup[] {
  const groups = new Map<string, AgentGroup>();
  const sortedMarkers = [...phaseMarkers].sort((left, right) => left.seq - right.seq);

  for (const agent of agents) {
    const phase = phaseForAgent(agent, phases, sortedMarkers);
    const key = `${phase.id}:${agent.label}`;
    const group = groups.get(key) ?? {
      phaseId: phase.id,
      label: agent.label,
      live: 0,
      cached: 0,
      failed: 0,
      running: 0,
      tokens: 0,
      events: 0,
      tools: 0,
      durationMs: 0,
    };

    if (agent.status === "cached") group.cached += 1;
    else group.live += 1;
    if (agent.status === "failed") group.failed += 1;
    if (agent.status === "running") group.running += 1;
    group.tokens += agent.tokens;
    group.events += agent.rawEvents + agent.rawText;
    group.tools += agent.toolCalls;
    group.durationMs += agent.durationMs;
    groups.set(key, group);
  }

  return Array.from(groups.values()).sort((left, right) => {
    const phaseDelta = phases.findIndex((phase) => phase.id === left.phaseId) - phases.findIndex((phase) => phase.id === right.phaseId);
    return phaseDelta || right.tokens - left.tokens || left.label.localeCompare(right.label);
  });
}

function phaseForAgent(
  agent: WorkflowAgentSpan,
  phases: LayoutPhase[],
  phaseMarkers: WorkflowPhaseMarker[],
): LayoutPhase {
  if (phaseMarkers.length > 0) {
    let selectedMarker = phaseMarkers[0];
    for (const marker of phaseMarkers) {
      if (marker.seq <= agent.startSeq) {
        selectedMarker = marker;
      }
    }
    const markerPhase = phases.find((phase) => phase.name === selectedMarker?.name);
    if (markerPhase) return markerPhase;
  }

  let selected = phases[0] ?? { id: "phase-run", name: "Run", seq: 1 };
  for (const phase of phases) {
    if (phase.seq <= agent.startSeq) {
      selected = phase;
    }
  }
  return selected;
}

function limitAgentGroups(groups: AgentGroup[], limit: number): AgentGroup[] {
  if (groups.length <= limit) return groups;

  const visible = groups.slice(0, limit - 1);
  const rest = groups.slice(limit - 1).reduce<AgentGroup>((total, group) => ({
    phaseId: total.phaseId,
    label: "other lanes",
    live: total.live + group.live,
    cached: total.cached + group.cached,
    failed: total.failed + group.failed,
    running: total.running + group.running,
    tokens: total.tokens + group.tokens,
    events: total.events + group.events,
    tools: total.tools + group.tools,
    durationMs: total.durationMs + group.durationMs,
  }), {
    phaseId: visible.at(-1)?.phaseId ?? groups[0]?.phaseId ?? "phase-run",
    label: "other lanes",
    live: 0,
    cached: 0,
    failed: 0,
    running: 0,
    tokens: 0,
    events: 0,
    tools: 0,
    durationMs: 0,
  });

  return [...visible, rest];
}

function agentGroupDetail(group: AgentGroup): string {
  const parts = [];
  if (group.live > 0) parts.push(`${formatNumber(group.live)} live`);
  if (group.cached > 0) parts.push(`${formatNumber(group.cached)} cached`);
  if (group.failed > 0) parts.push(`${formatNumber(group.failed)} failed`);
  if (group.tools > 0) parts.push(`${formatNumber(group.tools)} tools`);
  return parts.length > 0 ? parts.join(" / ") : "agent lane";
}

function groupStatus(group: AgentGroup): WorkflowNodeStatus {
  if (group.failed > 0) return "failed";
  if (group.running > 0) return "running";
  if (group.live === 0 && group.cached > 0) return "cached";
  return "completed";
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "node";
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function graphCanvasHeight(nodes: WorkflowFlowNode[]): number {
  const maxY = Math.max(...nodes.map((node) => node.position.y), 0);
  return clamp(maxY + 190, 430, 760);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
