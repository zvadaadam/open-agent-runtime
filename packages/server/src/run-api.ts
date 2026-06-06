import path from "node:path";
import { readFile, stat } from "node:fs/promises";

import type {
  TimedWorkflowEvent,
  WorkflowRunArtifactContent,
  WorkflowInsightsOptions,
  WorkflowInsightsReport,
  WorkflowRunApiInfo,
  WorkflowRunEventsResult,
  WorkflowRunInsight,
  WorkflowRunOperation,
  WorkflowRunOperationsResult,
  WorkflowRunSourceResult,
} from "@zvadaadam/agent-workflow-core";
import { readJsonl } from "@zvadaadam/agent-workflow-runtime";

import { collectWorkflowInsights } from "./insights.js";

const MAX_ARTIFACT_PREVIEW_BYTES = 256_000;

export interface WorkflowRunApi {
  getInfo(): Promise<WorkflowRunApiInfo>;
  getInsights(): Promise<WorkflowInsightsReport>;
  getRun(runId: string): Promise<WorkflowRunInsight | undefined>;
  getRunEvents(runId: string, options?: { afterSeq?: number }): Promise<WorkflowRunEventsResult | undefined>;
  getRunArtifact(runId: string, seq: number): Promise<WorkflowRunArtifactContent | undefined>;
  getRunSource(runId: string): Promise<WorkflowRunSourceResult | undefined>;
  getRunOperations(runId: string): Promise<WorkflowRunOperationsResult | undefined>;
}

export class LocalWorkflowRunApi implements WorkflowRunApi {
  private readonly options: WorkflowInsightsOptions;
  private readonly runtimeRoot: string;

  constructor(options: WorkflowInsightsOptions) {
    this.options = options;
    this.runtimeRoot = path.resolve(options.workspaceRoot, options.runtimeRoot ?? ".agent-runtime");
  }

  async getInfo(): Promise<WorkflowRunApiInfo> {
    return {
      backend: "local",
      label: "Local artifact store",
      storage: {
        kind: "filesystem",
        root: this.runtimeRoot,
      },
      realtime: "polling",
      capabilities: {
        durableArtifacts: true,
        mutableRuns: false,
        replayRuns: false,
        cancelRuns: false,
        bulkActions: false,
      },
    };
  }

  async getInsights(): Promise<WorkflowInsightsReport> {
    return collectWorkflowInsights(this.options);
  }

  async getRun(runId: string): Promise<WorkflowRunInsight | undefined> {
    const report = await this.getInsights();
    return report.runs.find((run) => run.runId === runId);
  }

  async getRunEvents(runId: string, options: { afterSeq?: number } = {}): Promise<WorkflowRunEventsResult | undefined> {
    const run = await this.getRun(runId);
    if (!run) {
      return undefined;
    }

    const events = await readJsonl<TimedWorkflowEvent>(path.join(run.runDir, "events.jsonl"));
    return {
      runId,
      events: events.filter((event) => event.seq > (options.afterSeq ?? 0)),
    };
  }

  async getRunArtifact(runId: string, seq: number): Promise<WorkflowRunArtifactContent | undefined> {
    const run = await this.getRun(runId);
    if (!run) {
      return undefined;
    }

    const artifact = run.artifactRefs.find((item) => item.seq === seq);
    if (!artifact) {
      return undefined;
    }

    const buffer = await readFile(artifact.path);
    const truncated = buffer.byteLength > MAX_ARTIFACT_PREVIEW_BYTES;
    const preview = truncated ? buffer.subarray(0, MAX_ARTIFACT_PREVIEW_BYTES) : buffer;

    return {
      runId,
      artifact,
      content: preview.toString("utf8"),
      sizeBytes: buffer.byteLength,
      truncated,
      encoding: "utf8",
    };
  }

  async getRunSource(runId: string): Promise<WorkflowRunSourceResult | undefined> {
    const run = await this.getRun(runId);
    if (!run) {
      return undefined;
    }

    const summary = await readSummary(run.runDir);
    const recordedPath = typeof summary.harnessPath === "string"
      ? resolveWorkflowPath(this.options.workspaceRoot, summary.harnessPath)
      : null;
    const sourcePath = recordedPath ?? await inferWorkflowSourcePath(this.options.workspaceRoot, run.harness);

    if (!sourcePath) {
      return {
        runId,
        sourcePath: null,
        content: "",
        available: false,
        resolvedBy: "missing",
        language: "unknown",
        message: "This run did not record a workflow source path, and no matching local workflow file was found.",
      };
    }

    try {
      return {
        runId,
        sourcePath,
        content: await readFile(sourcePath, "utf8"),
        available: true,
        resolvedBy: recordedPath ? "summary" : "inferred",
        language: languageForPath(sourcePath),
        message: recordedPath
          ? "Loaded workflow source from the path recorded in the run summary."
          : "Loaded workflow source by matching the harness name to a local workflow file.",
      };
    } catch (error) {
      return {
        runId,
        sourcePath,
        content: "",
        available: false,
        resolvedBy: recordedPath ? "summary" : "inferred",
        language: languageForPath(sourcePath),
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async getRunOperations(runId: string): Promise<WorkflowRunOperationsResult | undefined> {
    const run = await this.getRun(runId);
    if (!run) {
      return undefined;
    }

    return {
      runId,
      backend: "local",
      operations: localRunOperations(run),
    };
  }
}

export function createLocalWorkflowRunApi(options: WorkflowInsightsOptions): WorkflowRunApi {
  return new LocalWorkflowRunApi(options);
}

async function readSummary(runDir: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path.join(runDir, "summary.json"), "utf8")) as Record<string, unknown>;
}

function resolveWorkflowPath(workspaceRoot: string, sourcePath: string): string {
  return path.isAbsolute(sourcePath) ? sourcePath : path.resolve(workspaceRoot, sourcePath);
}

async function inferWorkflowSourcePath(workspaceRoot: string, harnessName: string): Promise<string | null> {
  const candidates = [
    path.join(workspaceRoot, "dist", "examples", `${harnessName}.workflow.js`),
    path.join(workspaceRoot, "examples", `${harnessName}.workflow.ts`),
    path.join(workspaceRoot, "examples", `${harnessName}.workflow.js`),
    path.join(workspaceRoot, `${harnessName}.workflow.ts`),
    path.join(workspaceRoot, `${harnessName}.workflow.js`),
  ];

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }

  return null;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function languageForPath(filePath: string): WorkflowRunSourceResult["language"] {
  if (filePath.endsWith(".ts")) return "typescript";
  if (filePath.endsWith(".js") || filePath.endsWith(".mjs")) return "javascript";
  return "unknown";
}

function localRunOperations(run: WorkflowRunInsight): WorkflowRunOperation[] {
  const encodedRunId = encodeURIComponent(run.runId);
  return [
    {
      id: "open-console",
      label: "Open console",
      description: "Open this run in the local run console.",
      method: "GET",
      href: `/runs/${encodedRunId}`,
      enabled: true,
    },
    {
      id: "events-json",
      label: "Events JSON",
      description: "Read the incremental event stream for this run.",
      method: "GET",
      href: `/api/runs/${encodedRunId}/events`,
      enabled: true,
    },
    {
      id: "replay-run",
      label: "Replay",
      description: "Run the same workflow again from a durable backend.",
      method: "POST",
      enabled: false,
      reason: "The local run console is read-only. Replay belongs in a process-aware executor or cloud backend.",
    },
    {
      id: "cancel-run",
      label: "Cancel",
      description: "Stop an active workflow run.",
      method: "POST",
      enabled: false,
      reason: run.status === "running"
        ? "This artifact store has no live process handle for cancellation."
        : "Completed local runs cannot be cancelled.",
    },
    {
      id: "delete-run",
      label: "Delete",
      description: "Remove a persisted run and its artifacts.",
      method: "DELETE",
      destructive: true,
      enabled: false,
      reason: "Deletion is intentionally not exposed by the read-only local API.",
    },
  ];
}
