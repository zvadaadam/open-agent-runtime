import type { TimedWorkflowEvent } from "./types.js";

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

export interface WorkflowRunEventsResult {
  runId: string;
  events: TimedWorkflowEvent[];
}

export interface WorkflowRunArtifactContent {
  runId: string;
  artifact: WorkflowArtifactRef;
  content: string;
  sizeBytes: number;
  truncated: boolean;
  encoding: "utf8";
}

export interface WorkflowRunSourceResult {
  runId: string;
  sourcePath: string | null;
  content: string;
  available: boolean;
  resolvedBy: "summary" | "inferred" | "missing";
  language: "javascript" | "typescript" | "unknown";
  message: string;
}

export interface WorkflowRunApiInfo {
  backend: "local" | "remote";
  label: string;
  storage: {
    kind: "filesystem" | "remote";
    root?: string;
  };
  realtime: "polling" | "streaming";
  capabilities: {
    durableArtifacts: boolean;
    mutableRuns: boolean;
    replayRuns: boolean;
    cancelRuns: boolean;
    bulkActions: boolean;
  };
}

export type WorkflowRunOperationMethod = "GET" | "POST" | "DELETE";

export interface WorkflowRunOperation {
  id: string;
  label: string;
  description: string;
  method: WorkflowRunOperationMethod;
  href?: string;
  enabled: boolean;
  destructive?: boolean;
  reason?: string;
}

export interface WorkflowRunOperationsResult {
  runId: string;
  backend: WorkflowRunApiInfo["backend"];
  operations: WorkflowRunOperation[];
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
