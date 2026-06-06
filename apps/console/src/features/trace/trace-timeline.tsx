import { useMemo } from "react";
import { Clock } from "lucide-react";
import type {
  TimedWorkflowEvent,
  WorkflowAgentSpan,
  WorkflowEventMarker,
  WorkflowRunEventsResult,
  WorkflowRunInsight,
} from "@zvadaadam/agent-workflow-core";

import { Badge } from "@/components/ui/badge";
import { compactText, formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { useSelectedTraceSpanKey, useSetSelectedTraceSpan } from "@/stores/console-store";

type TraceTimelineProps = {
  run: WorkflowRunInsight;
  events?: WorkflowRunEventsResult | undefined;
};

export function TraceTimeline({ run, events }: TraceTimelineProps) {
  const selectedSpanKey = useSelectedTraceSpanKey(run.runId);
  const setSelectedTraceSpan = useSetSelectedTraceSpan();
  const agents = useMemo(() => [...run.agents].sort((a, b) => a.startSeq - b.startSeq), [run.agents]);
  const selected = agents.find((agent) => agentSpanKey(agent) === selectedSpanKey) ?? agents[0];
  const timeRange = useMemo(() => getTimelineRange(run, agents), [run, agents]);
  const selectedEvents = useMemo(
    () => getSelectedEvents(selected, run.eventMarkers, events?.events ?? []),
    [events?.events, run.eventMarkers, selected],
  );

  if (agents.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
        No agent spans were recorded for this run.
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[420px] flex-col overflow-hidden border-y border-border bg-card">
      <div className="grid min-h-0 flex-1 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="flex min-w-0 flex-col border-b border-border xl:border-b-0 xl:border-r">
          <div className="grid shrink-0 gap-2 border-b border-border bg-muted/35 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase text-muted-foreground">Agent execution</p>
                <h3 className="text-sm font-semibold">Parallel spans across one workflow run</h3>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{formatDateTime(new Date(timeRange.start).toISOString())}</span>
                <span>{"->"}</span>
                <span>{formatDuration(timeRange.duration)}</span>
              </div>
            </div>
            <div className="grid grid-cols-[160px_minmax(220px,1fr)_96px] gap-3 text-xs font-medium uppercase text-muted-foreground">
              <span>Agent</span>
              <span>Relative timeline</span>
              <span>Evidence</span>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {agents.map((agent) => (
              <AgentSpanRow
                key={agentSpanKey(agent)}
                agent={agent}
                selected={selected ? agentSpanKey(selected) === agentSpanKey(agent) : false}
                range={timeRange}
                markers={run.eventMarkers.filter(
                  (marker) => marker.taskId === agent.taskId && marker.invocation === agent.invocation,
                )}
                onSelect={() => setSelectedTraceSpan(run.runId, agentSpanKey(agent))}
              />
            ))}
          </div>
        </section>

        <AgentInspector agent={selected} events={selectedEvents} range={timeRange} />
      </div>
    </div>
  );
}

function AgentSpanRow({
  agent,
  selected,
  range,
  markers,
  onSelect,
}: {
  agent: WorkflowAgentSpan;
  selected: boolean;
  range: TimelineRange;
  markers: WorkflowEventMarker[];
  onSelect: () => void;
}) {
  const left = timelinePercent(new Date(agent.startTime).getTime(), range);
  const width = Math.max(timelinePercent(new Date(agent.endTime).getTime(), range) - left, 1.5);

  return (
    <button
      type="button"
      className={[
        "grid w-full grid-cols-[160px_minmax(220px,1fr)_96px] items-center gap-3 border-b border-border px-3 py-2.5 text-left transition-colors last:border-b-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        selected ? "bg-muted" : "hover:bg-muted/45",
      ].join(" ")}
      onClick={onSelect}
    >
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-2">
          <span className={agentDotClass(agent.status)} />
          <span className="truncate text-sm font-medium">{agent.label}</span>
        </span>
        <span className="mt-1 block truncate text-xs text-muted-foreground">{agent.taskId}</span>
      </span>

      <span className="grid gap-1.5">
        <span className="relative h-6 overflow-hidden rounded border border-border bg-background">
          <span
            className={agentBarClass(agent.status)}
            style={{ left: `${left}%`, width: `${width}%` }}
          />
          {markers.slice(0, 14).map((marker) => (
            <span
              key={`${marker.seq}-${marker.kind}-${marker.invocation}`}
              className={markerClass(marker)}
              title={`${marker.label} / seq ${marker.seq}`}
              style={{ left: `${timelinePercent(new Date(marker.time).getTime(), range)}%` }}
            />
          ))}
        </span>
        <span className="flex justify-between gap-2 text-xs text-muted-foreground">
          <span>{formatDuration(agent.durationMs)}</span>
          <span className="truncate">
            {formatNumber(agent.rawEvents)} events / {formatNumber(agent.toolCalls)} tools
          </span>
        </span>
      </span>

      <span className="text-sm tabular-nums">
        {formatNumber(agent.tokens)}
        <span className="block text-xs text-muted-foreground">tokens</span>
      </span>
    </button>
  );
}

function AgentInspector({
  agent,
  events,
  range,
}: {
  agent: WorkflowAgentSpan | undefined;
  events: SelectedEvent[];
  range: TimelineRange;
}) {
  if (!agent) {
    return null;
  }

  return (
    <aside className="min-h-0 min-w-0 overflow-auto">
      <div className="flex items-start justify-between gap-3 border-b border-border px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase text-muted-foreground">Selected span</p>
          <h3 className="mt-1 break-words text-base font-semibold [overflow-wrap:anywhere]">{agent.label}</h3>
          <p className="mt-1 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {agent.taskId} / invocation {agent.invocation}
          </p>
        </div>
        <Badge tone={agent.status === "failed" ? "bad" : agent.status === "cached" ? "info" : "good"}>
          {agent.status}
        </Badge>
      </div>

      <SpanMeter agent={agent} range={range} />

      <dl className="grid grid-cols-2 gap-3 border-b border-border px-3 py-3 text-sm">
        <Fact label="Duration" value={formatDuration(agent.durationMs)} />
        <Fact label="Tokens" value={formatNumber(agent.tokens)} />
        <Fact label="Events" value={formatNumber(agent.rawEvents)} />
        <Fact label="Files" value={formatNumber(agent.filesChanged)} />
      </dl>

      <div className="border-b border-border bg-muted/25 px-3 py-3">
        <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">Final preview</p>
        <p className="break-words text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
          {compactText(agent.finalPreview || "No preview recorded.", 260)}
        </p>
      </div>

      <div className="px-3 py-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-medium uppercase text-muted-foreground">Span events</p>
          <Badge tone="neutral">{formatNumber(events.length)}</Badge>
        </div>
        <div className="max-h-64 overflow-auto rounded-md border border-border bg-background">
          {events.length > 0 ? (
            events.slice(0, 12).map((event) => (
              <div key={event.key} className="border-b border-border px-2.5 py-2 last:border-b-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium">{event.label}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">seq {event.seq}</span>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">{event.detail}</p>
              </div>
            ))
          ) : (
            <p className="p-3 text-sm text-muted-foreground">
              No detailed events were recorded for this span.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}

function SpanMeter({ agent, range }: { agent: WorkflowAgentSpan; range: TimelineRange }) {
  const left = timelinePercent(new Date(agent.startTime).getTime(), range);
  const width = Math.max(timelinePercent(new Date(agent.endTime).getTime(), range) - left, 1.5);

  return (
    <div className="border-b border-border px-3 py-3">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><Clock size={14} /> Start</span>
        <span>Finish</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateTime(agent.startTime)}</span>
        <span className="relative h-2 flex-1 overflow-hidden rounded bg-muted">
          <span className={agentMeterBarClass(agent.status)} style={{ left: `${left}%`, width: `${width}%` }} />
        </span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateTime(agent.endTime)}</span>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-medium">{value}</dd>
    </div>
  );
}

type TimelineRange = {
  start: number;
  end: number;
  duration: number;
};

function agentSpanKey(agent: WorkflowAgentSpan): string {
  return `${agent.taskId}:${agent.invocation}`;
}

function getTimelineRange(run: WorkflowRunInsight, agents: WorkflowAgentSpan[]): TimelineRange {
  const times = [
    new Date(run.startedAt).getTime(),
    new Date(run.completedAt).getTime(),
    ...agents.flatMap((agent) => [new Date(agent.startTime).getTime(), new Date(agent.endTime).getTime()]),
  ].filter((time) => Number.isFinite(time));

  const start = Math.min(...times);
  const end = Math.max(...times, start + 1);
  return { start, end, duration: Math.max(1, end - start) };
}

function timelinePercent(time: number, range: TimelineRange): number {
  return Math.min(100, Math.max(0, ((time - range.start) / range.duration) * 100));
}

type SelectedEvent = {
  key: string;
  seq: number;
  label: string;
  detail: string;
};

function getSelectedEvents(
  agent: WorkflowAgentSpan | undefined,
  markers: WorkflowEventMarker[],
  events: TimedWorkflowEvent[],
): SelectedEvent[] {
  if (!agent) return [];

  let invocation = 0;
  const detailed = events.flatMap((event) => {
    if (event.event.type === "workflow_started") {
      invocation += 1;
    }

    if (getEventTaskId(event) !== agent.taskId || invocation !== agent.invocation) {
      return [];
    }

    return [{
      key: `event-${event.seq}`,
      seq: event.seq,
      label: event.event.type,
      detail: labelTimedEvent(event),
    }];
  });

  if (detailed.length > 0) {
    return detailed;
  }

  return markers
    .filter((marker) => marker.taskId === agent.taskId && marker.invocation === agent.invocation)
    .map((marker) => ({
      key: `marker-${marker.seq}`,
      seq: marker.seq,
      label: marker.kind,
      detail: marker.label,
    }));
}

function getEventTaskId(event: TimedWorkflowEvent): string | undefined {
  if ("taskId" in event.event && typeof event.event.taskId === "string") {
    return event.event.taskId;
  }
  return undefined;
}

function labelTimedEvent(event: TimedWorkflowEvent): string {
  const value = event.event;
  if (value.type === "phase") return value.name;
  if (value.type === "task_started" || value.type === "task_cached") return value.label;
  if (value.type === "task_completed") return compactText(value.finalText, 120);
  if (value.type === "task_failed") return value.error;
  if (value.type === "artifact") return `${value.name} -> ${value.path}`;
  if (value.type === "log") return value.message;
  if (value.type === "tool_call_started") return value.tool;
  if (value.type === "file_changed") return `${value.changeType}: ${value.path}`;
  return compactText(JSON.stringify(value), 120);
}

function agentDotClass(status: WorkflowAgentSpan["status"]): string {
  if (status === "failed") return "size-2 shrink-0 rounded-full bg-status-danger";
  if (status === "cached") return "size-2 shrink-0 rounded-full bg-status-info";
  if (status === "running") return "size-2 shrink-0 rounded-full bg-status-warn";
  return "size-2 shrink-0 rounded-full bg-status-good";
}

function agentBarClass(status: WorkflowAgentSpan["status"]): string {
  const color = status === "failed"
    ? "bg-status-danger"
    : status === "cached"
      ? "bg-status-info"
      : status === "running"
        ? "bg-status-warn"
        : "bg-status-good";
  return `absolute inset-y-1 rounded ${color}`;
}

function agentMeterBarClass(status: WorkflowAgentSpan["status"]): string {
  const color = status === "failed"
    ? "bg-status-danger"
    : status === "cached"
      ? "bg-status-info"
      : status === "running"
        ? "bg-status-warn"
        : "bg-status-good";
  return `absolute inset-y-0 rounded ${color}`;
}

function markerClass(marker: WorkflowEventMarker): string {
  const color = marker.kind === "failure"
    ? "bg-status-danger"
    : marker.kind === "tool"
      ? "bg-status-tool"
      : marker.kind === "file"
        ? "bg-status-warn"
        : "bg-foreground";
  return `absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background ${color}`;
}
