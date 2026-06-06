import type {
  TimedWorkflowEvent,
  WorkflowAgentSpan,
  WorkflowArtifactRef,
  WorkflowEvent,
  WorkflowEventCount,
  WorkflowEventKind,
  WorkflowEventMarker,
  WorkflowPhaseMarker,
} from "@zvadaadam/agent-workflow-core";

import { numberValue, previewValue } from "./run-values.js";

interface AnnotatedTimedWorkflowEvent extends TimedWorkflowEvent {
  invocation: number;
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

type TaskCompletedEvent = Extract<WorkflowEvent, { type: "task_completed" }>;

export interface RunEventProjection {
  phases: string[];
  phaseMarkers: WorkflowPhaseMarker[];
  artifactRefs: WorkflowArtifactRef[];
  eventMarkers: WorkflowEventMarker[];
  eventCounts: WorkflowEventCount[];
  agents: WorkflowAgentSpan[];
  taskCompletions: TaskCompletedEvent[];
  agentStarts: number;
  agentCompletions: number;
  cachedAgents: number;
  rawAdapterEvents: number;
  totalTokens: number;
  hasTaskFailure: boolean;
}

export function projectRunEvents(events: TimedWorkflowEvent[]): RunEventProjection {
  const annotatedEvents = annotateEvents(events);
  const eventMarkers = annotatedEvents.map(toEventMarker);
  const taskCompletions = events
    .map((entry) => entry.event)
    .filter((event): event is TaskCompletedEvent => event.type === "task_completed");

  return {
    phases: uniquePhaseNames(events),
    phaseMarkers: annotatedEvents.flatMap((entry) => entry.event.type === "phase"
      ? [{ name: entry.event.name, seq: entry.seq, time: entry.time, invocation: entry.invocation }]
      : []),
    artifactRefs: annotatedEvents.flatMap((entry) => entry.event.type === "artifact"
      ? [{ name: entry.event.name, path: entry.event.path, seq: entry.seq, time: entry.time, invocation: entry.invocation }]
      : []),
    eventMarkers,
    eventCounts: countEventKinds(eventMarkers),
    agents: buildAgentSpans(annotatedEvents),
    taskCompletions,
    agentStarts: countEvents(events, "task_started"),
    agentCompletions: taskCompletions.length,
    cachedAgents: countEvents(events, "task_cached"),
    rawAdapterEvents: countEvents(events, "adapter_raw_event"),
    totalTokens: taskCompletions.reduce((total, event) => total + usageTokens(event.usage), 0),
    hasTaskFailure: events.some((entry) => entry.event.type === "task_failed"),
  };
}

export function durationMs(start: string, end: string): number {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
  return Math.max(0, endMs - startMs);
}

function uniquePhaseNames(events: TimedWorkflowEvent[]): string[] {
  const phases = events
    .map((entry) => entry.event)
    .filter((event) => event.type === "phase")
    .map((event) => event.name);
  return Array.from(new Set(phases));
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
      span.finalPreview = previewValue(event.finalText);
    } else if (event.type === "task_failed") {
      const span = ensureSpan(event.taskId, entry, event.taskId);
      span.status = "failed";
      span.endSeq = entry.seq;
      span.endTime = entry.time;
      span.finalPreview = previewValue(event.error);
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

function countEvents(events: TimedWorkflowEvent[], type: WorkflowEvent["type"]): number {
  return events.filter((entry) => entry.event.type === type).length;
}

function usageTokens(usage: Record<string, number> | undefined): number {
  if (!usage) return 0;
  return numberValue(usage.input_tokens) + numberValue(usage.output_tokens) + numberValue(usage.mockTokens);
}

function laterTime(left: string, right: string): string {
  if (!left) return right;
  if (!right) return left;
  return Date.parse(right) >= Date.parse(left) ? right : left;
}
