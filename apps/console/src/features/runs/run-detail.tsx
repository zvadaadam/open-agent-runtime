import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowLeft, Clock, Database, GitBranch, Zap } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type {
  TimedWorkflowEvent,
  WorkflowRunEventsResult,
  WorkflowRunInsight,
} from "@zvadaadam/agent-workflow-core";

import { ArtifactList } from "@/features/artifacts/artifact-list";
import { RunStatusBadge } from "@/features/runs/run-status";
import { TraceTimeline } from "@/features/trace/trace-timeline";
import { WorkflowView } from "@/features/workflow/workflow-view";
import { ConsolePage, ConsolePageHeader } from "@/components/shell/console-page";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { isRunDetailTab, useRunDetailTabState, useSetRunDetailTab } from "@/stores/console-store";

export function RunDetail({
  run,
  events,
}: {
  run: WorkflowRunInsight;
  events: WorkflowRunEventsResult | undefined;
}) {
  const activeTab = useRunDetailTabState(run.runId);
  const setRunDetailTab = useSetRunDetailTab();

  return (
    <ConsolePage className="max-w-[1640px]">
      <Tabs
        className="flex min-h-0 flex-1 flex-col"
        value={activeTab}
        onValueChange={(value) => {
          if (isRunDetailTab(value)) {
            setRunDetailTab(run.runId, value);
          }
        }}
      >
        <ConsolePageHeader className="grid gap-3">
          <Link to="/runs" className="inline-flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft size={16} />
            Runs
          </Link>
          <div className="min-w-0 max-w-[calc(100vw-2rem)] xl:max-w-none">
            <div className="flex min-w-0 items-start gap-2">
              <span className="mt-1 shrink-0">
                <RunStatusBadge run={run} />
              </span>
              <h1 className="w-full max-w-[18rem] whitespace-normal break-words text-2xl font-semibold tracking-normal [overflow-wrap:anywhere] sm:max-w-5xl">
                {run.product.headline}
              </h1>
            </div>
            <p className="mt-1 w-full max-w-[18rem] whitespace-normal break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere] sm:max-w-5xl">
              {run.product.subhead}
            </p>
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <Metric icon={<Clock size={14} />} label="Duration" value={formatDuration(run.durationMs)} />
            <Metric icon={<Zap size={14} />} label="Tokens" value={formatNumber(run.totalTokens)} />
            <Metric icon={<GitBranch size={14} />} label="Agents" value={formatNumber(run.agentCompletions)} />
            <Metric icon={<Database size={14} />} label="Artifacts" value={formatNumber(run.artifacts)} />
            <Metric icon={<Clock size={14} />} label="Started" value={formatDateTime(run.startedAt)} />
          </dl>
          <TabsList className="mt-1">
            <TabsTrigger value="workflow">Workflow</TabsTrigger>
            <TabsTrigger value="trace">Trace</TabsTrigger>
            <TabsTrigger value="artifacts">Artifacts</TabsTrigger>
            <TabsTrigger value="events">Events</TabsTrigger>
            <TabsIndicator />
          </TabsList>
        </ConsolePageHeader>

        <TabsPanel value="workflow" className="min-h-0 flex-1 overflow-auto py-3">
          <WorkflowView run={run} />
        </TabsPanel>
        <TabsPanel value="trace" className="min-h-0 flex-1 overflow-hidden py-3">
          <TraceTimeline run={run} events={events} />
        </TabsPanel>
        <TabsPanel value="artifacts" className="min-h-0 flex-1 overflow-hidden py-3">
          <ArtifactList run={run} />
        </TabsPanel>
        <TabsPanel value="events" className="min-h-0 flex-1 overflow-hidden py-3">
          <EventLog events={events?.events ?? []} />
        </TabsPanel>
      </Tabs>
    </ConsolePage>
  );
}

function EventLog({ events }: { events: TimedWorkflowEvent[] }) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: events.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 12,
  });

  const rows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const eventLabels = useMemo(() => events.map(labelEvent), [events]);

  if (events.length === 0) {
    return (
      <div className="border-y border-dashed border-border p-6 text-sm text-muted-foreground">
        No events were recorded for this run.
      </div>
    );
  }

  return (
    <div ref={parentRef} className="h-full min-h-[420px] overflow-auto border-y border-border bg-card">
      <div className="relative min-w-[720px]" style={{ height: totalSize }}>
        {rows.map((virtualRow) => {
          const event = events[virtualRow.index];
          if (!event) return null;
          return (
            <div
              key={event.seq}
              className="absolute left-0 right-0 grid grid-cols-[72px_170px_160px_minmax(0,1fr)] items-center gap-3 border-b border-border px-3 text-sm"
              style={{ height: virtualRow.size, transform: `translateY(${virtualRow.start}px)` }}
            >
              <span className="text-xs text-muted-foreground">seq {event.seq}</span>
              <span className="truncate text-xs text-muted-foreground">{formatDateTime(event.time)}</span>
              <Badge tone="neutral">{event.event.type}</Badge>
              <span className="truncate">{eventLabels[virtualRow.index]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function labelEvent(event: TimedWorkflowEvent): string {
  const value = event.event;
  if (value.type === "phase") return value.name;
  if (value.type === "task_started" || value.type === "task_cached") return value.label;
  if (value.type === "task_completed") return value.finalText;
  if (value.type === "artifact") return `${value.name} -> ${value.path}`;
  if (value.type === "log") return value.message;
  if (value.type === "workflow_started" || value.type === "workflow_completed") return value.runId;
  return JSON.stringify(value);
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm">
      <dt className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="truncate font-semibold">{value}</dd>
    </div>
  );
}
