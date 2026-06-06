import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { runWorkflow, startWorkflowRunServer } from "@zvadaadam/agent-workflow";
import type {
  AgentAdapter,
  AgentEvent,
  AgentRequest,
  TimedWorkflowEvent,
  WorkflowInsightsReport,
  WorkflowRunArtifactContent,
  WorkflowRunApi,
  WorkflowRunApiInfo,
  WorkflowRunOperationsResult,
  WorkflowRunSourceResult,
} from "@zvadaadam/agent-workflow";

test("local workflow server tracks a run from running to completed", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-server-"));
  const harnessPath = path.join(root, "live.workflow.js");
  await mkdir(path.dirname(harnessPath), { recursive: true });
  await writeFile(harnessPath, [
    "export const meta = { name: \"live-check\", description: \"Live server check\", phases: [\"Work\"] };",
    "export default async function run(ctx) {",
    "  await ctx.phase(\"Work\");",
    "  const result = await ctx.agent(\"Return ok\", { label: \"blocked-worker\" });",
    "  await ctx.artifact(\"live-proof\", { ok: true, result });",
    "  return { result };",
    "}",
  ].join("\n"));

  const adapter = new BlockingAdapter();
  const server = await startWorkflowRunServer({
    workspaceRoot: root,
    port: 0,
  });

  try {
    const baseUrl = apiBase(server.url);
    const workflow = runWorkflow({
      harnessPath,
      cwd: root,
      runId: "live-run",
      adapter,
    });

    const running = await waitForRunStatus(server.url, "live-run", "running");
    assert.equal(running.product.status, "running");
    assert.equal(running.harness, "live-check");

    const html = await fetchText(server.urlForRun("live-run"));
    assert.match(html, /Open Agent Workflow Console/);

    adapter.release();
    const result = await workflow;
    assert.equal(result.runId, "live-run");

    const completed = await waitForRunStatus(server.url, "live-run", "completed");
    assert.equal(completed.product.status, "succeeded");
    assert.equal(completed.artifacts, 1);

    const events = await fetchJson<{ events: unknown[] }>(`${baseUrl}/api/runs/live-run/events?after=0`);
    assert.ok(events.events.length >= 3);

    const artifactRef = completed.artifactRefs[0];
    assert.ok(artifactRef);
    const artifact = await fetchJson<WorkflowRunArtifactContent>(`${baseUrl}/api/runs/live-run/artifacts/${artifactRef.seq}`);
    assert.equal(artifact.artifact.name, "live-proof");
    assert.match(artifact.content, /"result": "ok"/);

    const source = await fetchJson<WorkflowRunSourceResult>(`${baseUrl}/api/runs/live-run/source`);
    assert.equal(source.available, true);
    assert.equal(source.resolvedBy, "summary");
    assert.equal(source.sourcePath, harnessPath);
    assert.match(source.content, /ctx\.artifact\("live-proof"/);

    const runtime = await fetchJson<WorkflowRunApiInfo>(`${baseUrl}/api/runtime`);
    assert.equal(runtime.backend, "local");
    assert.equal(runtime.realtime, "polling");

    const operations = await fetchJson<WorkflowRunOperationsResult>(`${baseUrl}/api/runs/live-run/operations`);
    assert.equal(operations.backend, "local");
    assert.equal(operations.operations.find((item) => item.id === "events-json")?.enabled, true);
    assert.equal(operations.operations.find((item) => item.id === "cancel-run")?.enabled, false);
  } finally {
    adapter.release();
    await server.close();
  }
});

test("workflow server can use an injected run API", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-workflow-server-api-"));
  const run = minimalRun("cloud-run");
  const report: WorkflowInsightsReport = {
    generatedAt: "2026-01-01T00:00:03.000Z",
    totals: {
      runs: 1,
      adapters: 1,
      events: 3,
      journalEntries: 0,
      agentStarts: 1,
      agentCompletions: 1,
      cachedAgents: 0,
      cacheHits: 0,
      cacheMisses: 1,
      artifacts: 0,
      totalTokens: 0,
      totalDurationMs: 2000,
    },
    adapters: [{ id: "cloud-agent", runs: 1, completions: 1, tokens: 0 }],
    runs: [run],
    recommendations: [],
  };
  const events: TimedWorkflowEvent[] = [
    { seq: 1, time: "2026-01-01T00:00:00.000Z", event: { type: "workflow_started", runId: run.runId, harness: { name: run.harness, description: "" } } },
    { seq: 2, time: "2026-01-01T00:00:01.000Z", event: { type: "phase", name: "Plan" } },
    { seq: 3, time: "2026-01-01T00:00:02.000Z", event: { type: "workflow_completed", runId: run.runId, final: { ok: true }, cacheHits: 0, cacheMisses: 1 } },
  ];
  const runApi: WorkflowRunApi = {
    async getInfo() {
      return {
        backend: "remote",
        label: "Injected cloud API",
        storage: { kind: "remote" },
        realtime: "streaming",
        capabilities: {
          durableArtifacts: true,
          mutableRuns: true,
          replayRuns: true,
          cancelRuns: true,
          bulkActions: true,
        },
      };
    },
    async getInsights() {
      return report;
    },
    async getRun(runId: string) {
      return runId === run.runId ? run : undefined;
    },
    async getRunEvents(runId: string, options: { afterSeq?: number } = {}) {
      if (runId !== run.runId) return undefined;
      return {
        runId,
        events: events.filter((event) => event.seq > (options.afterSeq ?? 0)),
      };
    },
    async getRunArtifact() {
      return undefined;
    },
    async getRunSource(runId: string) {
      if (runId !== run.runId) return undefined;
      return {
        runId,
        sourcePath: "cloud://workflows/cloud-harness.workflow.ts",
        content: "export const meta = { name: \"cloud-harness\" };",
        available: true,
        resolvedBy: "summary",
        language: "typescript",
        message: "Loaded from injected API.",
      };
    },
    async getRunOperations(runId: string) {
      if (runId !== run.runId) return undefined;
      return {
        runId,
        backend: "remote",
        operations: [
          {
            id: "replay-run",
            label: "Replay",
            description: "Replay this run through the remote backend.",
            method: "POST",
            enabled: true,
          },
        ],
      };
    },
  };
  const server = await startWorkflowRunServer({
    workspaceRoot: root,
    port: 0,
    runApi,
  });

  try {
    const baseUrl = apiBase(server.url);
    assert.match(await fetchText(server.urlForRun("cloud-run")), /Open Agent Workflow Console/);
    const fetchedReport = await fetchJson<WorkflowInsightsReport>(`${baseUrl}/api/insights`);
    assert.equal(fetchedReport.runs[0]?.runId, "cloud-run");

    const fetchedRun = await fetchJson<WorkflowInsightsReport["runs"][number]>(`${baseUrl}/api/runs/cloud-run`);
    assert.equal(fetchedRun.harness, "cloud-harness");

    const fetchedEvents = await fetchJson<{ events: TimedWorkflowEvent[] }>(`${baseUrl}/api/runs/cloud-run/events?after=1`);
    assert.deepEqual(fetchedEvents.events.map((event) => event.seq), [2, 3]);

    const fetchedRuntime = await fetchJson<WorkflowRunApiInfo>(`${baseUrl}/api/runtime`);
    assert.equal(fetchedRuntime.backend, "remote");
    assert.equal(fetchedRuntime.capabilities.replayRuns, true);

    const fetchedOperations = await fetchJson<WorkflowRunOperationsResult>(`${baseUrl}/api/runs/cloud-run/operations`);
    assert.equal(fetchedOperations.operations[0]?.id, "replay-run");
  } finally {
    await server.close();
  }
});

class BlockingAdapter implements AgentAdapter {
  id = "blocking-test";
  displayName = "Blocking Test Adapter";
  capabilities = {
    streaming: true,
    structuredOutput: false,
    resume: false,
    approvals: false,
    fileEdits: false,
    shell: false,
    worktreeIsolation: false,
    mcp: false,
    customTools: false,
  };

  private released = false;
  private releaseWaiters: Array<() => void> = [];

  async *start(request: AgentRequest): AsyncIterable<AgentEvent> {
    yield {
      type: "text_delta",
      taskId: request.taskId,
      text: "blocked",
    };
    await this.waitUntilReleased();
    yield {
      type: "task_completed",
      taskId: request.taskId,
      finalText: "ok",
      usage: { mockTokens: 1 },
    };
  }

  release(): void {
    this.released = true;
    for (const waiter of this.releaseWaiters.splice(0)) {
      waiter();
    }
  }

  private waitUntilReleased(): Promise<void> {
    if (this.released) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.releaseWaiters.push(resolve);
    });
  }
}

async function waitForRunStatus(
  url: string,
  runId: string,
  status: "running" | "completed" | "failed",
): Promise<WorkflowInsightsReport["runs"][number]> {
  const apiUrl = url.replace("/runs", "/api/insights");
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const report = await fetchJson<WorkflowInsightsReport>(apiUrl);
    const run = report.runs.find((item) => item.runId === runId);
    if (run?.status === status) {
      return run;
    }
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${runId} to become ${status}`);
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  return await response.json() as T;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  return await response.text();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function apiBase(url: string): string {
  return url.replace("/runs", "");
}

function minimalRun(runId: string): WorkflowInsightsReport["runs"][number] {
  return {
    runId,
    runDir: `cloud://runs/${runId}`,
    status: "completed",
    harness: "cloud-harness",
    adapter: "cloud-agent",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:02.000Z",
    durationMs: 2000,
    maxSeq: 3,
    cacheHits: 0,
    cacheMisses: 1,
    events: 3,
    journalEntries: 0,
    phases: ["Plan"],
    phaseMarkers: [{ name: "Plan", seq: 2, time: "2026-01-01T00:00:01.000Z", invocation: 1 }],
    agents: [],
    eventMarkers: [],
    eventCounts: [],
    agentStarts: 1,
    agentCompletions: 1,
    cachedAgents: 0,
    rawAdapterEvents: 0,
    artifacts: 0,
    artifactRefs: [],
    totalTokens: 0,
    finalPreview: "{\"ok\":true}",
    debug: {
      headline: "Injected run API is healthy.",
      facts: [],
      diagnostics: [],
      nextSteps: [],
    },
    product: {
      kind: "generic",
      status: "succeeded",
      headline: "cloud-harness completed on cloud-agent",
      subhead: "Injected API contract.",
      metrics: [],
      decisionCards: [],
      nextAction: "Use the same API shape for cloud-backed run stores.",
    },
  };
}
