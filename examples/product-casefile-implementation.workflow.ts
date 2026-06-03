export const meta = {
  name: "product-casefile-implementation",
  description: "Narrow workflow that adds a selected-run case-file reading path to the workflow insights HTML.",
  inputs: {
    sitePath: "Path to generated workflow-insights.html",
    dataPath: "Path to generated workflow-insights-data.json",
    targetRun: "Run id to keep selected during QA",
    repoRoot: "Repository root for agent orientation",
  },
  phases: ["Context", "Focused Review", "Implement Case File", "Verify", "Report"],
};

type WorkflowContextLike = {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: {
    label?: string;
    role?: string;
    sandbox?: "read-only" | "workspace-write" | "full-access";
    tools?: string[];
  }): Promise<T>;
  parallel<T>(tasks: Array<() => Promise<T>>, options?: { concurrency?: number }): Promise<T[]>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
};

export default async function run(ctx: WorkflowContextLike) {
  const sitePath = ctx.args.sitePath ?? "site/workflow-insights.html";
  const dataPath = ctx.args.dataPath ?? "site/workflow-insights-data.json";
  const targetRun = ctx.args.targetRun ?? "autoresearch-claude-3loops";
  const repoRoot = ctx.args.repoRoot ?? ".";

  const guardrails = [
    `Repository root/current working directory: ${repoRoot}`,
    "Use only relative repository paths such as src/insights.ts and tests/insights.test.ts.",
    "Do not search outside the repository. Do not run find /, find /Users, or parent-directory scans.",
    "Use rg --files and rg inside the repository if you need to locate code.",
    `Target generated page: ${sitePath}`,
    `Target generated data: ${dataPath}`,
    `Target run: ${targetRun}`,
  ].join("\n");

  await ctx.phase("Context");
  await ctx.log(`Adding a selected-run product case file for ${targetRun}`);

  await ctx.phase("Focused Review");
  const [productRead, technicalRead] = await ctx.parallel([
    () => ctx.agent<string>(
      [
        "You are the product reviewer.",
        "Inspect src/insights.ts, tests/insights.test.ts, and the generated HTML/data.",
        "Return the smallest user-visible case-file structure that would make the selected run read as a product review instead of a raw dashboard.",
        "Limit to 6 bullets. Be concrete.",
        guardrails,
      ].join("\n"),
      { label: "product-reviewer", role: "product-reviewer", sandbox: "read-only" },
    ),
    () => ctx.agent<string>(
      [
        "You are the frontend reviewer.",
        "Inspect src/insights.ts and tests/insights.test.ts.",
        "Return exact renderer/test targets for adding a compact selected-run case-file section.",
        "Limit to 6 bullets. Mention both client-side renderSelectedRun and SSR renderSelectedRun duplication.",
        guardrails,
      ].join("\n"),
      { label: "frontend-reviewer", role: "frontend-reviewer", sandbox: "read-only" },
    ),
  ], { concurrency: 2 });

  await ctx.phase("Implement Case File");
  const implementation = await ctx.agent<string>(
    [
      "You are the implementation agent. Edit files.",
      "Implement this exact product change:",
      "",
      "Add a compact selected-run case-file section to workflow-insights.html, generated from src/insights.ts.",
      "The section should appear after the product hero and before the decision board.",
      "It should have class `case-file` and contain:",
      "- a heading or label: `Run Case File`",
      "- three or four compact steps/cards that explain how to read the run:",
      "  1. Outcome: product headline or first metric",
      "  2. Decision: accepted/total decision rounds",
      "  3. Evidence: adapter, run id, artifacts/agents",
      "  4. Debug: diagnostics/trace/corpus are below and collapsed",
      "Use existing run/product fields only. Do not invent new data in workflow-insights-data.json.",
      "",
      "Required source targets:",
      "- src/insights.ts CSS: add .case-file, .case-step, and responsive styling.",
      "- src/insights.ts client renderer: add renderCaseFile(run) and call it in client renderSelectedRun after renderProductHero(run).",
      "- src/insights.ts SSR renderer: add the equivalent case-file HTML in TypeScript renderSelectedRun after product hero.",
      "- src/insights.ts: rename Runtime Corpus summary to `All Runs & Telemetry` so the bottom section reads like optional debug/corpus, not the primary page.",
      "- tests/insights.test.ts: assert case-file exists, appears after product-hero and before decision-board, contains `Run Case File`, contains collapsed-debug language, and no <details open> regression.",
      "",
      "Do not perform broad refactors. Do not manually edit site/workflow-insights.html except by running the generator.",
      "Run `node --run build`, `node --run test`, and `node --run insights-site`.",
      "Return files changed, summary, verification commands, and caveats.",
      "",
      JSON.stringify({ targetRun, productRead, technicalRead, guardrails }),
    ].join("\n"),
    { label: "casefile-implementer", role: "implementation-agent", sandbox: "workspace-write" },
  );

  await ctx.phase("Verify");
  const verification = await ctx.agent<string>(
    [
      "You are the independent verifier. Do not edit files.",
      "Run `node --run build`, `node --run test`, and `node --run insights-site`.",
      "Inspect src/insights.ts, tests/insights.test.ts, and site/workflow-insights.html.",
      "PASS only if:",
      "- `case-file` exists in generated HTML.",
      "- `Run Case File` is visible in generated HTML.",
      "- case-file markup appears after product-hero and before decision-board.",
      "- Runtime Diagnostics, Technical Trace, and All Runs & Telemetry are collapsed by default.",
      "- Tests pass.",
      "Return PASS or FAIL with evidence.",
      "",
      JSON.stringify({ targetRun, implementation, guardrails }),
    ].join("\n"),
    { label: "casefile-verifier", role: "qa-verifier", sandbox: "workspace-write" },
  );

  await ctx.phase("Report");
  const artifact = await ctx.artifact("product-casefile-implementation-report", {
    sitePath,
    dataPath,
    targetRun,
    productRead,
    technicalRead,
    implementation,
    verification,
  });

  return {
    targetRun,
    artifact: artifact.path,
    implementation,
    verification,
  };
}
