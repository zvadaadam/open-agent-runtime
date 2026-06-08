import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { MockAdapter, runWorkflow } from "@zvadaadam/agent-workflow";
import { loadHarness, parseHarnessSource, readJsonl } from "@zvadaadam/agent-workflow-runtime";
import type { AgentAdapter, TimedWorkflowEvent } from "@zvadaadam/agent-workflow-core";

test("runtime executes a harness and writes events, journal, artifacts, and summary", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-test-"));
  const harnessPath = await writeAuditHarness();
  const result = await runWorkflow({
    harnessPath,
    runsRoot,
    runId: "audit",
    adapter: new MockAdapter(),
    args: { topic: "Replay" },
    concurrency: 3,
  });

  assert.equal(result.runId, "audit");
  assert.equal(result.cacheHits, 0);
  assert.ok(result.cacheMisses > 0);
  assert.equal(typeof result.final, "object");

  const events = await readJsonl<TimedWorkflowEvent>(path.join(result.runDir, "events.jsonl"));
  assert.ok(events.some((entry) => entry.event.type === "phase" && entry.event.name === "Discover"));
  assert.ok(events.some((entry) => entry.event.type === "task_started"));
  assert.ok(events.some((entry) => entry.event.type === "artifact"));

  const journal = await readJsonl<unknown>(path.join(result.runDir, "journal.jsonl"));
  assert.ok(journal.some((entry) => isJournalResult(entry)));

  const summary = JSON.parse(await readFile(result.summaryPath, "utf8")) as { cacheMisses: number; final: unknown };
  assert.equal(summary.cacheMisses, result.cacheMisses);
  assert.equal(typeof summary.final, "object");
});

test("runtime reuses cached agent results on an unchanged rerun", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-replay-"));
  const harnessPath = await writeAuditHarness();
  const first = await runWorkflow({
    harnessPath,
    runsRoot,
    runId: "audit",
    adapter: new MockAdapter(),
    args: { topic: "Replay" },
  });
  const second = await runWorkflow({
    harnessPath,
    runsRoot,
    runId: "audit",
    adapter: new MockAdapter(),
    args: { topic: "Replay" },
  });

  assert.ok(first.cacheMisses > 0);
  assert.equal(second.cacheMisses, 0);
  assert.equal(second.cacheHits, first.cacheMisses);

  const events = await readJsonl<TimedWorkflowEvent>(path.join(second.runDir, "events.jsonl"));
  const cachedEvents = events.filter((entry) => entry.event.type === "task_cached");
  assert.equal(cachedEvents.length, first.cacheMisses);
});

test("runtime rejects run ids that would escape the run root", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-run-id-"));
  const harnessPath = await writeAuditHarness();

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath,
        runsRoot,
        runId: "../escape",
        adapter: new MockAdapter(),
      }),
    /Invalid runId/,
  );
});

test("runtime rejects concurrent active runs with the same run id", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-run-lock-"));
  const harness = await writeHarness(`
export const meta = { name: "locked_run", description: "Holds a run open long enough to check duplicate starts" };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export default async function run(ctx) {
  await ctx.phase("Hold");
  await delay(50);
  return { ok: true };
}
`);

  const first = runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "same-run",
    adapter: new MockAdapter(),
  });
  await delay(10);

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "same-run",
        adapter: new MockAdapter(),
      }),
    /already active/,
  );

  const result = await first;
  assert.equal((result.final as { ok?: unknown }).ok, true);
});

test("runtime resolves relative harness paths from workflow cwd", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "agent-runtime-workspace-"));
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-relative-runs-"));
  await writeFile(
    path.join(workspace, "relative.workflow.js"),
    `
export const meta = { name: "relative_harness", description: "Loads relative to cwd" };
export default async function run(ctx) {
  return { cwdTopic: ctx.args.topic };
}
`,
    "utf8",
  );

  const result = await runWorkflow({
    cwd: workspace,
    harnessPath: "relative.workflow.js",
    runsRoot,
    runId: "relative",
    adapter: new MockAdapter(),
    args: { topic: "cwd" },
  });

  assert.equal((result.final as { cwdTopic?: unknown }).cwdTopic, "cwd");
});

test("runtime times out async top-level harness loading and writes a failed summary", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-async-load-"));
  const harness = await writeHarness(`
export const meta = { name: "async_load_timeout", description: "Never resolves during module load" };
await new Promise(() => {});
export default async function run() {
  return { ok: true };
}
`);

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "async-load",
        adapter: new MockAdapter(),
      }),
    /Timed out loading/,
  );

  const summary = JSON.parse(await readFile(path.join(runsRoot, "async-load", "summary.json"), "utf8")) as {
    status: string;
    error?: string;
  };
  assert.equal(summary.status, "failed");
  assert.match(summary.error ?? "", /Timed out loading/);
});

test("runtime does not replay cached agent results after harness source changes", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-source-cache-"));
  const directory = await mkdtemp(path.join(tmpdir(), "agent-runtime-harness-cache-"));
  const harness = path.join(directory, "cache.workflow.js");
  const source = (version: string) => `
export const meta = { name: "cache_namespace", description: "Namespaces replay by harness source" };
${version}
export default async function run(ctx) {
  const result = await ctx.agent("Inspect the same prompt", { label: "same-worker" });
  return { result };
}
`;

  await writeFile(harness, source("const version = 1;"), "utf8");
  const first = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "cache-source",
    adapter: new MockAdapter(),
  });

  await writeFile(harness, source("const version = 2;"), "utf8");
  const second = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "cache-source",
    adapter: new MockAdapter(),
  });

  assert.equal(first.cacheMisses, 1);
  assert.equal(second.cacheHits, 0);
  assert.equal(second.cacheMisses, 1);
});

test("runtime does not replay cached agent results after workflow args change", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-args-cache-"));
  const harness = await writeHarness(`
export const meta = { name: "args_cache_namespace", description: "Namespaces replay by workflow args" };
export default async function run(ctx) {
  const result = await ctx.agent("Inspect the same prompt", { label: "same-worker" });
  return { topic: ctx.args.topic, result };
}
`);

  const first = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "cache-args",
    adapter: new MockAdapter(),
    args: { topic: "first" },
  });
  const second = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "cache-args",
    adapter: new MockAdapter(),
    args: { topic: "second" },
  });

  assert.equal(first.cacheMisses, 1);
  assert.equal(second.cacheHits, 0);
  assert.equal(second.cacheMisses, 1);
});

test("harness parser accepts literal metadata and runtime-created phases", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-phases-"));
  const harness = await writeHarness(`
export const meta = {
  name: "dynamic_phase_test",
  description: "Verifies that declared phases are documentation only.",
  phases: ["Declared Only"],
  inputs: { topic: "Topic to inspect" },
};

export default async function run(ctx) {
  await ctx.phase("Runtime Only");
  const result = await ctx.agent("Inspect " + ctx.args.topic, { label: "inspector" });
  return { result };
}
`);

  const result = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "dynamic-phases",
    adapter: new MockAdapter(),
    args: { topic: "phases" },
  });
  const events = await readJsonl<TimedWorkflowEvent>(path.join(result.runDir, "events.jsonl"));
  const phases = events.flatMap((entry) => (entry.event.type === "phase" ? [entry.event.name] : []));

  assert.deepEqual(phases, ["Runtime Only"]);
});

test("harness parser rejects non-deterministic or non-literal harnesses", () => {
  const validMeta = `export const meta = { name: "bad_case", description: "Bad harness" };`;
  const cases: Array<{ name: string; source: string; match: RegExp }> = [
    {
      name: "meta is not first",
      source: `const before = true;\n${validMeta}\nexport default function run() { return before; }`,
      match: /first statement/,
    },
    {
      name: "meta uses a function call",
      source: `export const meta = { name: makeName(), description: "Bad harness" };\nexport default function run() { return {}; }`,
      match: /JSON-like literals|literal/,
    },
    {
      name: "meta uses spread",
      source: `export const meta = { name: "bad_case", description: "Bad harness", ...extra };\nexport default function run() { return {}; }`,
      match: /spread/,
    },
    {
      name: "import after meta",
      source: `${validMeta}\nimport fs from "node:fs";\nexport default function run() { return fs; }`,
      match: /imports are disabled/,
    },
    {
      name: "import.meta reference",
      source: `${validMeta}\nexport default function run() { return import.meta.url; }`,
      match: /import\.meta is disabled/,
    },
    {
      name: "require call",
      source: `${validMeta}\nexport default function run() { return require("node:fs"); }`,
      match: /require\(\) calls are disabled/,
    },
    {
      name: "Date.now call",
      source: `${validMeta}\nexport default function run() { return Date["n" + "ow"](); }`,
      match: /Date\.now\(\) is disabled/,
    },
    {
      name: "Math.random call",
      source: `${validMeta}\nexport default function run() { return Math[\`random\`](); }`,
      match: /Math\.random\(\) is disabled/,
    },
    {
      name: "new Date",
      source: `${validMeta}\nexport default function run() { return new Date(); }`,
      match: /new Date\(\) is disabled/,
    },
    {
      name: "extra named export",
      source: `${validMeta}\nexport const other = 1;\nexport default function run() { return other; }`,
      match: /Only the first/,
    },
    {
      name: "bad default export",
      source: `${validMeta}\nexport default 42;`,
      match: /default export must be a run function/,
    },
  ];

  for (const item of cases) {
    assert.throws(() => parseHarnessSource(item.source), item.match, item.name);
  }
});

test("loadHarness accepts default arrow run functions", async () => {
  const harness = await writeHarness(`
export const meta = { name: "arrow_run", description: "Supports default arrow run functions" };
export default async (ctx) => {
  await ctx.phase("Arrow");
  return { ok: true };
};
`);

  const loaded = await loadHarness(harness);
  assert.equal(loaded.meta.name, "arrow_run");
  assert.equal(typeof loaded.run, "function");
});

test("runtime returns structured agent output when the adapter supports schema", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-structured-"));
  const harness = await writeHarness(`
export const meta = { name: "structured_agent", description: "Returns schema-backed worker output" };
export default async function run(ctx) {
  await ctx.phase("Structured");
  const result = await ctx.agent("Return a small structured result", {
    label: "structured-worker",
    schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        score: { type: "number" },
        ok: { type: "boolean" }
      },
      required: ["title", "score", "ok"]
    }
  });
  return result;
}
`);

  const result = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "structured",
    adapter: new MockAdapter(),
  });

  assert.equal(typeof result.final, "object");
  assert.ok(result.final !== null);
  assert.equal(typeof (result.final as { title?: unknown }).title, "string");
  assert.equal(typeof (result.final as { score?: unknown }).score, "number");
  assert.equal(typeof (result.final as { ok?: unknown }).ok, "boolean");

  const journal = await readJsonl<unknown>(path.join(result.runDir, "journal.jsonl"));
  assert.ok(journal.some((entry) => isJournalResult(entry) && hasStructuredResult(entry)));
});

test("runtime rejects adapter events with a mismatched task id", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-task-id-"));
  const harness = await writeHarness(`
export const meta = { name: "task_id_validation", description: "Rejects provider events for the wrong task" };
export default async function run(ctx) {
  return await ctx.agent("Use a mismatched adapter", { label: "mismatch" });
}
`);
  const adapter: AgentAdapter = {
    ...new MockAdapter(),
    async *start() {
      yield { type: "task_completed", taskId: "wrong-task", finalText: "bad" };
    },
  };

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "task-id",
        adapter,
      }),
    /mismatched taskId/,
  );
});

test("runtime writes distinct artifact files for parallel artifact calls with the same name", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-parallel-artifacts-"));
  const harness = await writeHarness(`
export const meta = { name: "parallel_artifacts", description: "Writes artifacts from parallel tasks" };
export default async function run(ctx) {
  await ctx.phase("Artifacts");
  const artifacts = await ctx.parallel(
    [0, 1, 2].map((index) => () => ctx.artifact("same-name", { index })),
    { concurrency: 3 }
  );
  return { paths: artifacts.map((artifact) => artifact.path) };
}
`);

  const result = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "parallel-artifacts",
    adapter: new MockAdapter(),
  });

  const paths = (result.final as { paths: string[] }).paths;
  assert.equal(paths.length, 3);
  assert.equal(new Set(paths).size, 3);
  for (const artifactPath of paths) {
    assert.match(await readFile(artifactPath, "utf8"), /"index":/);
  }
});

test("parallel stops launching new work after the first failure and waits for active tasks", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-parallel-failure-"));
  const harness = await writeHarness(`
export const meta = { name: "parallel_failure", description: "Fails inside a parallel block" };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export default async function run(ctx) {
  await ctx.phase("Parallel");
  await ctx.parallel([
    async () => {
      await ctx.log("first-started");
      throw new Error("first failed");
    },
    async () => {
      await ctx.log("second-started");
      await delay(25);
      await ctx.log("second-finished");
    },
    async () => {
      await ctx.log("third-should-not-start");
    },
  ], { concurrency: 2 });
}
`);

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "parallel-failure",
        adapter: new MockAdapter(),
      }),
    /first failed/,
  );

  await delay(50);
  const events = await readJsonl<TimedWorkflowEvent>(path.join(runsRoot, "parallel-failure", "events.jsonl"));
  const logs = events.flatMap((entry) => (entry.event.type === "log" ? [entry.event.message] : []));
  assert.ok(logs.includes("first-started"));
  assert.ok(logs.includes("second-started"));
  assert.ok(logs.includes("second-finished"));
  assert.equal(logs.includes("third-should-not-start"), false);
  assert.ok(logs.indexOf("second-started") < logs.indexOf("second-finished"));
});

test("runtime fails cleanly when workflow returns an unawaited agent promise", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-unawaited-"));
  const harness = await writeHarness(`
export const meta = { name: "unawaited_agent", description: "Fails when an agent promise leaks into the final result" };
export default async function run(ctx) {
  const pending = ctx.agent("Inspect missing await", { label: "missing-await" });
  return { pending };
}
`);

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "unawaited",
        adapter: new MockAdapter(),
      }),
    /structured-cloneable/,
  );

  const summary = JSON.parse(await readFile(path.join(runsRoot, "unawaited", "summary.json"), "utf8")) as {
    status: string;
    error?: string;
  };
  assert.equal(summary.status, "failed");
  assert.match(summary.error ?? "", /structured-cloneable/);
});

test("runtime writes a failed summary when harness loading fails", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-load-failure-"));
  const harness = await writeHarness(`
const before = true;
export const meta = { name: "bad_load", description: "Invalid because meta is not first" };
export default async function run() {
  return before;
}
`);

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "bad-load",
        adapter: new MockAdapter(),
      }),
    /first statement/,
  );

  const summary = JSON.parse(await readFile(path.join(runsRoot, "bad-load", "summary.json"), "utf8")) as {
    status: string;
    error?: string;
    harness?: { name?: string };
  };
  assert.equal(summary.status, "failed");
  assert.match(summary.error ?? "", /first statement/);
  assert.equal(summary.harness?.name, "case.workflow.js");
});

test("runtime ignores observer errors from onEvent callbacks", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-observer-"));
  const harness = await writeHarness(`
export const meta = { name: "observer_error", description: "Observer failures should not fail runs" };
export default async function run(ctx) {
  await ctx.phase("Observe");
  return { ok: true };
}
`);

  const result = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "observer",
    adapter: new MockAdapter(),
    onEvent: () => {
      throw new Error("observer broke");
    },
  });

  assert.equal((result.final as { ok?: unknown }).ok, true);
  const summary = JSON.parse(await readFile(result.summaryPath, "utf8")) as { status: string };
  assert.equal(summary.status, "completed");

  const asyncObserver = await runWorkflow({
    harnessPath: harness,
    runsRoot,
    runId: "async-observer",
    adapter: new MockAdapter(),
    onEvent: () => Promise.reject(new Error("async observer broke")) as never,
  });
  assert.equal((asyncObserver.final as { ok?: unknown }).ok, true);
});

test("runtime rejects non-JSON workflow results before completing the run", async () => {
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-json-result-"));
  const harness = await writeHarness(`
export const meta = { name: "non_json_result", description: "Returns a structured-cloneable but non-JSON value" };
export default async function run() {
  return { bad: 1n };
}
`);

  await assert.rejects(
    () =>
      runWorkflow({
        harnessPath: harness,
        runsRoot,
        runId: "non-json",
        adapter: new MockAdapter(),
      }),
    /JSON-serializable/,
  );

  const summary = JSON.parse(await readFile(path.join(runsRoot, "non-json", "summary.json"), "utf8")) as {
    status: string;
    error?: string;
  };
  assert.equal(summary.status, "failed");
  assert.match(summary.error ?? "", /JSON-serializable/);
});

test("ctx.workflow keeps child harness paths inside the workflow cwd", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "agent-runtime-child-workspace-"));
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-child-runs-"));
  const parentHarness = path.join(workspace, "parent.workflow.js");
  await writeFile(
    parentHarness,
    `
export const meta = { name: "parent", description: "Attempts to load a child outside cwd" };
export default async function run(ctx) {
  return await ctx.workflow("../outside.workflow.js");
}
`,
    "utf8",
  );

  await assert.rejects(
    () =>
      runWorkflow({
        cwd: workspace,
        harnessPath: parentHarness,
        runsRoot,
        runId: "child-escape",
        adapter: new MockAdapter(),
      }),
    /child harness path must stay inside/,
  );
});

test("ctx.workflow validates child workflow final results", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "agent-runtime-child-validation-"));
  const runsRoot = await mkdtemp(path.join(tmpdir(), "agent-runtime-child-validation-runs-"));
  await writeFile(
    path.join(workspace, "parent.workflow.js"),
    `
export const meta = { name: "parent_validation", description: "Runs a child that returns invalid JSON" };
export default async function run(ctx) {
  return await ctx.workflow("child.workflow.js");
}
`,
    "utf8",
  );
  await writeFile(
    path.join(workspace, "child.workflow.js"),
    `
export const meta = { name: "child_validation", description: "Returns a non-JSON value" };
export default async function run() {
  return { bad: 1n };
}
`,
    "utf8",
  );

  await assert.rejects(
    () =>
      runWorkflow({
        cwd: workspace,
        harnessPath: "parent.workflow.js",
        runsRoot,
        runId: "child-validation",
        adapter: new MockAdapter(),
      }),
    /JSON-serializable/,
  );
});

function isJournalResult(value: unknown): boolean {
  return value !== null && typeof value === "object" && "type" in value && value.type === "agent_result";
}

function hasStructuredResult(value: unknown): boolean {
  if (value === null || typeof value !== "object" || !("result" in value)) {
    return false;
  }
  const result = value.result;
  return result !== null && typeof result === "object" && "structured" in result;
}

async function writeHarness(source: string): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "agent-runtime-harness-"));
  const harnessPath = path.join(directory, "case.workflow.js");
  await writeFile(harnessPath, source, "utf8");
  return harnessPath;
}

async function writeAuditHarness(): Promise<string> {
  return writeHarness(`
export const meta = {
  name: "mock-security-audit",
  description: "Self-contained runtime test harness",
  inputs: { topic: "Subject to audit" },
  phases: ["Discover", "Report"],
};

export default async function run(ctx) {
  const topic = ctx.args.topic ?? "Open Agent Workflow";
  await ctx.phase("Discover");
  const result = await ctx.agent("Review " + topic, { label: "discover-targets" });
  await ctx.phase("Report");
  const artifact = await ctx.artifact("final-report", { topic, result });
  return { topic, result, artifact: artifact.path };
}
`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
