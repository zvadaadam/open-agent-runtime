import path from "node:path";

import { sha256, shortHash } from "@zvadaadam/agent-workflow-core";
import { loadHarness } from "./harness.js";
import { RunStore } from "./store.js";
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

interface RuntimeState {
  callIndex: number;
  cacheHits: number;
  cacheMisses: number;
  budget: { agentCalls: number };
}

export async function runWorkflow(options: WorkflowRunOptions): Promise<WorkflowRunResult> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const runsRoot = path.resolve(cwd, options.runsRoot ?? ".agent-runtime/runs");
  const runId = options.runId ?? createRunId();
  const runDir = path.join(runsRoot, runId);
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
    options.onEvent?.(timed);
    return timed;
  };

  const harnessPath = path.resolve(options.harnessPath);
  const harness = await loadHarness(harnessPath);
  await emit({ type: "workflow_started", runId, harness: harness.meta });
  const summaryBase = {
    runId,
    harness: harness.meta,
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
  });

  let final: unknown;
  try {
    final = await executeHarness(harness, ctx);
    assertStructuredCloneable(final, "Workflow result");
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

function createContext(params: {
  cwd: string;
  args: Record<string, string>;
  adapter: WorkflowRunOptions["adapter"];
  concurrency: number;
  store: RunStore;
  state: RuntimeState;
  emit: (event: TimedWorkflowEvent["event"]) => Promise<TimedWorkflowEvent>;
  journalResults: Awaited<ReturnType<RunStore["loadJournalResults"]>>;
}): WorkflowContext {
  const { cwd, args, adapter, concurrency, store, state, emit, journalResults } = params;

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
      const childPath = path.resolve(cwd, harnessPath);
      const childHarness = await loadHarness(childPath);
      const childCtx = { ...ctx, args: { ...args, ...childArgs } };
      return (await executeHarness(childHarness, childCtx)) as T;
    },
  };

  return ctx;
}

async function runWithConcurrency<T>(tasks: Array<() => Promise<T>>, concurrency: number): Promise<T[]> {
  if (concurrency < 1 || !Number.isInteger(concurrency)) {
    throw new Error("parallel concurrency must be a positive integer");
  }

  const results = new Array<T>(tasks.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (next < tasks.length) {
      const index = next++;
      const task = tasks[index];
      if (!task) {
        continue;
      }
      results[index] = await task();
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()),
  );
  return results;
}

export function createRunId(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
