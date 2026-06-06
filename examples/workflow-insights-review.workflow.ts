export const meta = {
  name: "workflow-insights-review",
  description: "Uses real workers to audit the workflow console, insight data, and runtime evidence.",
  phases: ["Fan Out Review", "Synthesize"],
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  parallel<T>(tasks: Array<() => Promise<T>>): Promise<T[]>;
  agent<T = unknown>(prompt: string, options?: { label?: string; sandbox?: "read-only" }): Promise<T>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
}) {
  const sitePath = ctx.args.sitePath ?? "apps/console";
  const dataPath = ctx.args.dataPath ?? ".agent-runtime/complex-smoke-data/workflow-insights-data.json";
  const sentinel = ctx.args.sentinel ?? "AGENT_RUNTIME_COMPLEX_SMOKE_OK";

  await ctx.phase("Fan Out Review");
  await ctx.log("Launching real workers to inspect the console app, data, and runtime evidence.");

  const reviews = await ctx.parallel([
    () => ctx.agent<string>(
      [
        `Inspect ${sitePath} and ${dataPath}.`,
        "Verify the console is a product app for Open Agent Workflow runs.",
        "Verify the data shows at least one mock adapter run, at least one codex-exec run, cache-hit evidence, artifacts, and raw adapter events.",
        "If all of that is true, return exactly METRICS_REVIEW_OK. Otherwise return a concise failure report.",
      ].join("\n"),
      { label: "metrics-reviewer", sandbox: "read-only" },
    ),
    () => ctx.agent<string>(
      [
        "Inspect README.md and docs/real-backend-notes.md.",
        "Verify the project documents node --run real-smoke, node --run complex-smoke, CodexExecAdapter, and the fact that Deus Machine was reference architecture rather than copied code.",
        "If all of that is true, return exactly DOCS_REVIEW_OK. Otherwise return a concise failure report.",
      ].join("\n"),
      { label: "docs-reviewer", sandbox: "read-only" },
    ),
    () => ctx.agent<string>(
      [
        "Inspect .agent-runtime/real-smoke-runs and .agent-runtime/complex-smoke-inputs.",
        "Verify there is non-mock Codex evidence with adapter_raw_event and task_completed events, plus mock replay evidence with cache hits.",
        "If all of that is true, return exactly EVIDENCE_REVIEW_OK. Otherwise return a concise failure report.",
      ].join("\n"),
      { label: "evidence-reviewer", sandbox: "read-only" },
    ),
  ]);

  await ctx.phase("Synthesize");
  const ok = reviews.some((review) => review.includes("METRICS_REVIEW_OK"))
    && reviews.some((review) => review.includes("DOCS_REVIEW_OK"))
    && reviews.some((review) => review.includes("EVIDENCE_REVIEW_OK"));
  const final = ok
    ? `${sentinel}\nAll review agents found the expected workflow usage evidence.`
    : `Workflow insights review failed:\n${reviews.join("\n\n---\n\n")}`;
  const artifact = await ctx.artifact("workflow-insights-review", { ok, reviews, final });

  return {
    ok,
    sentinel,
    final,
    artifact: artifact.path,
  };
}
