import type {
  WorkflowInsightsReport,
  WorkflowRunArtifactContent,
  WorkflowRunApiInfo,
  WorkflowRunEventsResult,
  WorkflowRunInsight,
  WorkflowRunSourceResult,
} from "@zvadaadam/agent-workflow-core";

export const runQueries = {
  runtime: {
    queryKey: ["runtime"] as const,
    queryFn: () => fetchJson<WorkflowRunApiInfo>("/api/runtime"),
  },
  insights: {
    queryKey: ["insights"] as const,
    queryFn: () => fetchJson<WorkflowInsightsReport>("/api/insights"),
  },
  run: (runId: string) => ({
    queryKey: ["run", runId] as const,
    queryFn: () => fetchJson<WorkflowRunInsight>(`/api/runs/${encodeURIComponent(runId)}`),
  }),
  events: (runId: string) => ({
    queryKey: ["run-events", runId] as const,
    queryFn: () => fetchJson<WorkflowRunEventsResult>(`/api/runs/${encodeURIComponent(runId)}/events`),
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
