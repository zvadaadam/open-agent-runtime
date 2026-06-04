import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { runWorkflow, startWorkflowRunServer } from "../src/index.js";
import type { AgentAdapter, AgentEvent, AgentRequest, WorkflowInsightsReport } from "../src/index.js";

test("local workflow server tracks a run from running to completed", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-runtime-server-"));
  const harnessPath = path.join(root, "live.workflow.js");
  await mkdir(path.dirname(harnessPath), { recursive: true });
  await writeFile(harnessPath, [
    "export const meta = { name: \"live-check\", description: \"Live server check\", phases: [\"Work\"] };",
    "export default async function run(ctx) {",
    "  await ctx.phase(\"Work\");",
    "  const result = await ctx.agent(\"Return ok\", { label: \"blocked-worker\" });",
    "  return { result };",
    "}",
  ].join("\n"));

  const adapter = new BlockingAdapter();
  const server = await startWorkflowRunServer({
    workspaceRoot: root,
    port: 0,
  });

  try {
    const workflow = runWorkflow({
      harnessPath,
      cwd: root,
      runId: "live-run",
      adapter,
    });

    const running = await waitForRunStatus(server.url, "live-run", "running");
    assert.equal(running.product.status, "running");
    assert.equal(running.harness, "live-check");

    const html = await fetchText(`${server.url}?run=live-run`);
    assert.match(html, /Workflow Run Review/);
    assert.match(html, /live-run/);

    adapter.release();
    const result = await workflow;
    assert.equal(result.runId, "live-run");

    const completed = await waitForRunStatus(server.url, "live-run", "completed");
    assert.equal(completed.product.status, "succeeded");

    const events = await fetchJson<{ events: unknown[] }>(`${server.url.replace("/workflow-insights.html", "")}/api/runs/live-run/events?after=0`);
    assert.ok(events.events.length >= 3);
  } finally {
    adapter.release();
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
  const apiUrl = url.replace("/workflow-insights.html", "/api/insights");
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
