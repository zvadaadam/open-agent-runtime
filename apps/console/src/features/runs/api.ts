import type { Query } from "@tanstack/react-query";
import type {
  WorkflowInsightsReport,
  WorkflowRunArtifactContent,
  WorkflowRunApiInfo,
  WorkflowRunEventsResult,
  WorkflowRunInsight,
  WorkflowRunSourceResult,
} from "@zvadaadam/agent-workflow-core";

export const LIVE_REFETCH_MS = 1_000;
export const IDLE_REFETCH_MS = 10_000;

export const runQueries = {
  runtime: {
    queryKey: ["runtime"] as const,
    queryFn: () => fetchJson<WorkflowRunApiInfo>("/api/runtime"),
  },
  insights: {
    queryKey: ["insights"] as const,
    queryFn: () => fetchJson<WorkflowInsightsReport>("/api/insights"),
    refetchInterval: insightsRefetchInterval,
  },
  run: (runId: string) => ({
    queryKey: ["run", runId] as const,
    queryFn: () => fetchJson<WorkflowRunInsight>(`/api/runs/${encodeURIComponent(runId)}`),
    refetchInterval: runRefetchInterval,
  }),
  events: (runId: string, live = false) => ({
    queryKey: ["run-events", runId] as const,
    queryFn: () => fetchJson<WorkflowRunEventsResult>(`/api/runs/${encodeURIComponent(runId)}/events`),
    refetchInterval: live ? LIVE_REFETCH_MS : IDLE_REFETCH_MS,
  }),
  artifact: (runId: string, seq: number) => ({
    queryKey: ["run-artifact", runId, seq] as const,
    queryFn: () => fetchJson<WorkflowRunArtifactContent>(`/api/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(seq)}`),
  }),
  source: (runId: string) => ({
    queryKey: ["run-source", runId] as const,
    queryFn: () => fetchJson<WorkflowRunSourceResult>(`/api/runs/${encodeURIComponent(runId)}/source`),
  }),
};

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed ${response.status}: ${url}`);
  }
  return await response.json() as T;
}

function hasRunningRuns(report: WorkflowInsightsReport | undefined): boolean {
  return report?.runs.some((run) => run.status === "running") ?? false;
}

function insightsRefetchInterval(
  query: Query<WorkflowInsightsReport, Error, WorkflowInsightsReport, readonly ["insights"]>,
): number {
  return hasRunningRuns(query.state.data) ? LIVE_REFETCH_MS : IDLE_REFETCH_MS;
}

function runRefetchInterval(
  query: Query<WorkflowRunInsight, Error, WorkflowRunInsight, readonly ["run", string]>,
): number {
  return query.state.data?.status === "running" ? LIVE_REFETCH_MS : IDLE_REFETCH_MS;
}
