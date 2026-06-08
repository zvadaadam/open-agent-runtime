import { mkdir, open, rm } from "node:fs/promises";
import path from "node:path";

import { sha256, shortHash } from "@zvadaadam/agent-workflow-core";
import { loadHarness } from "./harness.js";
import { assertJsonPersistable, RunStore } from "./store.js";
import type {
  AgentEvent,
  AgentOptions,
  ArtifactRef,
  HarnessModule,
  Json,
  TimedWorkflowEvent,
  WorkflowContext,
  WorkflowRunOptions,
  WorkflowRunResult,
} from "@zvadaadam/agent-workflow-core";

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

interface RuntimeState {
  callIndex: number;
  cacheHits: number;
  cacheMisses: number;
  budget: { agentCalls: number };
}

export async function runWorkflow(options: WorkflowRunOptions): Promise<WorkflowRunResult> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const runsRoot = path.resolve(cwd, options.runsRoot ?? ".agent-runtime/runs");
  const runId = validateRunId(options.runId ?? createRunId());
  const runDir = resolveContainedRunDir(runsRoot, runId);
  const releaseRunLock = await acquireRunLock(runDir, runId);
  try {
    return await runWorkflowWithLock({
      ...options,
      cwd,
      runsRoot,
      runId,
      runDir,
    });
  } finally {
    await releaseRunLock();
  }
}

async function runWorkflowWithLock(
  options: WorkflowRunOptions & {
    cwd: string;
    runsRoot: string;
    runId: string;
    runDir: string;
  },
): Promise<WorkflowRunResult> {
  const { cwd, runId, runDir } = options;
  const adapter = options.adapter;
  const store = new RunStore(runDir);
  await store.init();

  const journalResults = await store.loadJournalResults();
  const state: RuntimeState = {
    callIndex: 0,
    cacheHits: 0,
    cacheMisses: 0,
    budget: { agentCalls: 0 },
  };

  const emit = async (event: TimedWorkflowEvent["event"]) => {
    const timed = await store.emit(event);
    try {
      const observed = options.onEvent?.(timed) as unknown;
      void Promise.resolve(observed).catch(() => {});
    } catch {
      // Progress observers are not part of workflow correctness. Keep CLI/UI
      // callbacks from corrupting a durable run.
    }
    return timed;
  };

  const harnessPath = resolveHarnessPath(cwd, options.harnessPath);
  let harness: HarnessModule;
  try {
    harness = await loadHarness(harnessPath);
  } catch (error) {
    await store.writeSummary({
      ...createSummaryBase({
        runId,
        harness: fallbackHarnessMeta(harnessPath),
        harnessPath,
        adapter,
        runDir,
        store,
      }),
      status: "failed",
      final: null,
      error: error instanceof Error ? error.message : String(error),
      cacheHits: 0,
      cacheMisses: 0,
    });
    throw error;
  }

  await emit({ type: "workflow_started", runId, harness: harness.meta });
  const summaryBase = createSummaryBase({
    runId,
    harness: harness.meta,
    harnessPath,
    runDir,
    adapter,
    store,
  });
  await store.writeSummary({
    ...summaryBase,
    status: "running",
    final: null,
    cacheHits: 0,
    cacheMisses: 0,
  });

  const ctx = createContext({
    cwd,
    args: options.args ?? {},
    adapter: options.adapter,
    concurrency: options.concurrency ?? 4,
    store,
    state,
    emit,
    journalResults,
    harness,
  });

  let final: unknown;
  try {
    final = await executeHarness(harness, ctx);
    assertWorkflowResult(final);
  } catch (error) {
    await store.writeSummary({
      ...summaryBase,
      status: "failed",
      final: null,
      error: error instanceof Error ? error.message : String(error),
      cacheHits: state.cacheHits,
      cacheMisses: state.cacheMisses,
    });
    throw error;
  }

  await emit({ type: "workflow_completed", runId, final, cacheHits: state.cacheHits, cacheMisses: state.cacheMisses });

  await store.writeSummary({
    ...summaryBase,
    status: "completed",
    final,
    cacheHits: state.cacheHits,
    cacheMisses: state.cacheMisses,
  });

  return {
    runId,
    runDir,
    adapter: { id: adapter.id, displayName: adapter.displayName },
    final,
    cacheHits: state.cacheHits,
    cacheMisses: state.cacheMisses,
    summaryPath: store.summaryPath,
  };
}

async function executeHarness(harness: HarnessModule, ctx: WorkflowContext): Promise<unknown> {
  return await harness.run(ctx);
}

function assertWorkflowResult(value: unknown): void {
  assertStructuredCloneable(value, "Workflow result");
  assertJsonPersistable(value, "Workflow result");
}

function assertStructuredCloneable(value: unknown, label: string): void {
  try {
    structuredClone(value);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${label} must be structured-cloneable. This often means a workflow returned a Promise or function; check for a missing await around agent(), parallel(), pipeline(), or workflow(). ${detail}`,
    );
  }
}

function createSummaryBase(params: {
  runId: string;
  harness: HarnessModule["meta"];
  harnessPath: string;
  adapter: WorkflowRunOptions["adapter"];
  runDir: string;
  store: RunStore;
}) {
  const { runId, harness, harnessPath, adapter, runDir, store } = params;
  return {
    runId,
    harness,
    harnessPath,
    adapter: {
      id: adapter.id,
      displayName: adapter.displayName,
      capabilities: adapter.capabilities,
    },
    runDir,
    eventsPath: store.eventsPath,
    journalPath: store.journalPath,
    artifactsDir: store.artifactsDir,
  };
}

function fallbackHarnessMeta(harnessPath: string): HarnessModule["meta"] {
  return {
    name: path.basename(harnessPath),
    description: "Workflow harness failed before metadata could be loaded.",
  };
}

function assertAdapterTaskId(event: AgentEvent, expectedTaskId: string, label: string): void {
  if (event.taskId !== expectedTaskId) {
    throw new Error(
      `Adapter event for ${label} used mismatched taskId '${event.taskId}', expected '${expectedTaskId}'`,
    );
  }
}

function createContext(params: {
  cwd: string;
  args: Record<string, string>;
  adapter: WorkflowRunOptions["adapter"];
  concurrency: number;
  store: RunStore;
  state: RuntimeState;
  emit: (event: TimedWorkflowEvent["event"]) => Promise<TimedWorkflowEvent>;
  journalResults: Awaited<ReturnType<RunStore["loadJournalResults"]>>;
  harness: HarnessModule;
}): WorkflowContext {
  const { cwd, args, adapter, concurrency, store, state, emit, journalResults, harness } = params;

  const ctx: WorkflowContext = {
    args,
    budget: state.budget,
    agent: async <T = unknown>(prompt: string, options: AgentOptions = {}): Promise<T> => {
      const callIndex = state.callIndex++;
      state.budget.agentCalls += 1;
      const label = options.label ?? `agent-${callIndex + 1}`;
      const taskId = `agent-${String(callIndex + 1).padStart(4, "0")}`;
      const stableOptions = {
        label,
        role: options.role,
        schema: options.schema,
        model: options.model,
        sandbox: options.sandbox,
        tools: options.tools,
        metadata: options.metadata,
        adapter: adapter.id,
      };
      const promptHash = shortHash(prompt);
      const stepKey = sha256({
        primitive: "agent",
        harness: {
          sourceHash: harness.sourceHash,
        },
        args,
        callIndex,
        prompt,
        options: stableOptions,
      });
      const cached = journalResults.get(stepKey);

      if (cached) {
        state.cacheHits += 1;
        await emit({ type: "task_cached", taskId, stepKey, label });
        return cached.result.returnValue as T;
      }

      state.cacheMisses += 1;
      await emit({ type: "task_started", taskId, stepKey, label, promptHash });
      await store.journal({ type: "agent_started", stepKey, taskId, label, promptHash });

      let completion: Extract<AgentEvent, { type: "task_completed" }> | undefined;
      for await (const event of adapter.start({
        taskId,
        prompt,
        cwd,
        label,
        ...(options.role === undefined ? {} : { role: options.role }),
        ...(options.schema === undefined ? {} : { schema: options.schema }),
        ...(options.model === undefined ? {} : { model: options.model }),
        ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
        ...(options.tools === undefined ? {} : { tools: options.tools }),
        ...(options.metadata === undefined ? {} : { metadata: options.metadata }),
      })) {
        assertAdapterTaskId(event, taskId, label);
        await emit(event);
        if (event.type === "task_completed") {
          completion = event;
        }
        if (event.type === "task_failed") {
          throw new Error(`Agent ${label} failed: ${event.error}`);
        }
      }

      if (!completion) {
        throw new Error(`Agent ${label} completed without a task_completed event`);
      }

      const returnValue = options.schema ? completion.structured : completion.finalText;
      await store.journal({
        type: "agent_result",
        stepKey,
        taskId,
        label,
        result: {
          returnValue,
          finalText: completion.finalText,
          ...(completion.structured === undefined ? {} : { structured: completion.structured }),
          ...(completion.usage === undefined ? {} : { usage: completion.usage }),
        },
      });
      return returnValue as T;
    },
    parallel: async <T>(tasks: Array<() => Promise<T>>, options?: { concurrency?: number }): Promise<T[]> => {
      return runWithConcurrency(tasks, options?.concurrency ?? concurrency);
    },
    pipeline: async <T, U>(
      items: T[],
      ...stages: Array<(item: T | U, index: number) => Promise<U>>
    ): Promise<U[]> => {
      let current: Array<T | U> = items;
      for (const stage of stages) {
        current = await ctx.parallel(current.map((item, index) => () => stage(item, index)));
      }
      return current as U[];
    },
    phase: async (name: string): Promise<void> => {
      await emit({ type: "phase", name });
    },
    log: async (message: string): Promise<void> => {
      await emit({ type: "log", message });
    },
    artifact: async (name: string, value: Json | string): Promise<ArtifactRef> => {
      const artifactPath = await store.writeArtifact(name, value);
      await emit({ type: "artifact", name, path: artifactPath });
      return { name, path: artifactPath };
    },
    workflow: async <T = unknown>(harnessPath: string, childArgs: Record<string, string> = {}): Promise<T> => {
      const childPath = resolveChildHarnessPath(cwd, harnessPath);
      const childHarness = await loadHarness(childPath);
      const childCtx = createContext({
        ...params,
        args: { ...args, ...childArgs },
        harness: childHarness,
      });
      const final = await executeHarness(childHarness, childCtx);
      assertWorkflowResult(final);
      return final as T;
    },
  };

  return ctx;
}

function validateRunId(runId: string): string {
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new Error(
      `Invalid runId '${runId}'. Use only letters, numbers, dots, underscores, and hyphens; path separators are not allowed.`,
    );
  }
  return runId;
}

function resolveContainedRunDir(runsRoot: string, runId: string): string {
  const runDir = path.resolve(runsRoot, runId);
  if (!isPathInside(runDir, runsRoot)) {
    throw new Error(`Run directory for '${runId}' must stay inside runsRoot`);
  }
  return runDir;
}

function resolveHarnessPath(cwd: string, harnessPath: string): string {
  return path.isAbsolute(harnessPath) ? path.resolve(harnessPath) : path.resolve(cwd, harnessPath);
}

function resolveChildHarnessPath(cwd: string, harnessPath: string): string {
  if (path.isAbsolute(harnessPath)) {
    throw new Error("ctx.workflow() child harness paths must be relative to the workflow cwd");
  }

  const resolved = path.resolve(cwd, harnessPath);
  if (!isPathInside(resolved, cwd)) {
    throw new Error("ctx.workflow() child harness path must stay inside the workflow cwd");
  }
  return resolved;
}

function isPathInside(childPath: string, parentPath: string): boolean {
  const relative = path.relative(parentPath, childPath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function acquireRunLock(runDir: string, runId: string): Promise<() => Promise<void>> {
  await mkdir(runDir, { recursive: true });
  const lockPath = path.join(runDir, ".run.lock");
  let handle;
  try {
    handle = await open(lockPath, "wx");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      throw new Error(`Run '${runId}' is already active. Use a different runId or remove the stale lock.`);
    }
    throw error;
  }

  await handle.writeFile(JSON.stringify({
    runId,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  }));

  return async () => {
    await handle.close();
    await rm(lockPath, { force: true });
  };
}

async function runWithConcurrency<T>(tasks: Array<() => Promise<T>>, concurrency: number): Promise<T[]> {
  if (concurrency < 1 || !Number.isInteger(concurrency)) {
    throw new Error("parallel concurrency must be a positive integer");
  }

  const results = new Array<T>(tasks.length);
  let next = 0;
  let failed = false;
  let firstError: unknown;

  async function worker(): Promise<void> {
    while (!failed && next < tasks.length) {
      const index = next++;
      const task = tasks[index];
      if (!task) {
        continue;
      }
      try {
        results[index] = await task();
      } catch (error) {
        if (!failed) {
          failed = true;
          firstError = error;
        }
        return;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()),
  );
  if (failed) {
    throw firstError;
  }
  return results;
}

export function createRunId(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
