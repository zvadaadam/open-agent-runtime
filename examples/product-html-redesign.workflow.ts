export const meta = {
  name: "product-html-redesign",
  description: "Workflow-owned product redesign pass for the static workflow insights HTML.",
  inputs: {
    sitePath: "Path to generated workflow-insights.html",
    dataPath: "Path to generated workflow-insights-data.json",
    targetRun: "Run id to keep selected during QA",
    brief: "Product redesign brief",
  },
  phases: ["Context", "Expert Critique", "Synthesize Direction", "Implement", "Verify", "Report"],
};

type WorkflowContextLike = {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: {
    label?: string;
    role?: string;
    model?: string;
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
  const brief = ctx.args.brief ?? [
    "Improve the generated workflow insights HTML so it feels like a product run review, not a raw observability dashboard.",
    "The first screen should answer: what happened, why it matters, what the workflow decided, and what evidence proves this was a real workflow run.",
    "Do not show all data at once. Default to the selected-run story and progressive disclosure. Raw trace/corpus internals must stay collapsed.",
    "Prefer small durable source changes in src/insights.ts and focused tests in tests/insights.test.ts.",
  ].join(" ");

  const sourceFiles = [
    "src/insights.ts",
    "tests/insights.test.ts",
    "scripts/build-insights-site.ts",
    "site/workflow-insights.html",
    "site/workflow-insights-data.json",
  ];

  const sharedContext = [
    `Repository root/current working directory: ${repoRoot}`,
    `Generated HTML: ${sitePath}`,
    `Generated data: ${dataPath}`,
    `Target run: ${targetRun}`,
    `Brief: ${brief}`,
    `Relevant files: ${sourceFiles.join(", ")}`,
    "Use relative paths from the repository root, for example src/insights.ts. Never use /src/insights.ts.",
    "Do not run broad filesystem searches such as find / or find /Users. If you need file discovery, use `rg --files` inside the repository.",
    "Use repository-local evidence. Cite exact functions/classes when possible.",
  ].join("\n");

  await ctx.phase("Context");
  await ctx.log(`Starting product HTML redesign workflow for ${targetRun}`);

  await ctx.phase("Expert Critique");
  const [product, informationDesign, frontend] = await ctx.parallel([
    () => ctx.agent<string>(
      [
        "You are the product lead for Open Agent Worfklow.",
        "Inspect the current generated HTML/data and renderer source.",
        "Decide what the page is actually for. Be strict: remove or demote anything that does not help a user understand one selected workflow run.",
        "Return a concise acceptance checklist with user-visible outcomes.",
        "Limit to 8 bullets.",
        sharedContext,
      ].join("\n"),
      {
        label: "product-lead",
        role: "product-lead",
        model: "haiku",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
    () => ctx.agent<string>(
      [
        "You are the information designer.",
        "Critique the current HTML as a visualization: hierarchy, scannability, progressive disclosure, labels, mobile reading order, and what should not be visible by default.",
        "Propose one focused layout direction. Avoid decorative dashboards, decorative gradients, and showing all traces at once.",
        "Limit to 8 bullets with concrete CSS/markup targets.",
        sharedContext,
      ].join("\n"),
      {
        label: "information-designer",
        role: "information-designer",
        model: "haiku",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
    () => ctx.agent<string>(
      [
        "You are the frontend technical lead.",
        "Inspect src/insights.ts and tests. Identify the smallest safe implementation path for a product-quality selected-run HTML review.",
        "Call out renderer duplication between SSR and client-side rendering, test hooks, and browser QA checks.",
        "Limit to 8 bullets with exact functions/classes.",
        sharedContext,
      ].join("\n"),
      {
        label: "frontend-lead",
        role: "frontend-lead",
        model: "haiku",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
  ], { concurrency: 3 });

  await ctx.phase("Synthesize Direction");
  const direction = await ctx.agent<string>(
    [
      "You are the lead editor for the redesign.",
      "Synthesize the three critiques into an implementation brief.",
      "The answer must have exactly these sections:",
      "1. Product promise",
      "2. First-screen reading path",
      "3. What should be hidden by default",
      "4. Source edit checklist",
      "5. Verification checklist",
      "",
      JSON.stringify({ product, informationDesign, frontend }),
    ].join("\n"),
    {
      label: "direction-synthesis",
      role: "lead-editor",
      model: "haiku",
      sandbox: "read-only",
      tools: [],
    },
  );

  await ctx.phase("Implement");
  const implementation = await ctx.agent<string>(
    [
      "You are the implementation agent inside Open Agent Worfklow. You are allowed to edit files.",
      "Implement the redesign brief. Keep the change durable and scoped.",
      "You are already running in the repository root. First orient with `pwd` and `rg --files src tests examples site`, then edit relative paths only.",
      "Do not search outside the repository. Do not run `find /`, `find /Users`, or any command that scans parent directories.",
      "If a synthesized line number is stale, use `rg` for the function/class name in src/insights.ts instead of searching the whole machine.",
      "",
      "Required visible outcome:",
      "- The selected run should read as a product run review/case file, not a telemetry dump.",
      "- The first visible region should have a clear outcome, compact run identity/evidence, and a human reading path.",
      "- Add one product-centric structure if useful, such as a story/brief/decision summary panel, but do not add decorative clutter.",
      "- Decision-loop information should remain compact and understandable.",
      "- Runtime Diagnostics, Technical Trace, and Runtime Corpus must be collapsed by default.",
      "- Browser/mobile safety: avoid horizontal overflow and text clipping.",
      "- Update tests so regressions are caught.",
      "- Run `node --run build`, `node --run test`, and `node --run insights-site` before returning.",
      "",
      "Return files changed, what changed, commands run, and caveats.",
      "",
      JSON.stringify({ targetRun, brief, direction }),
    ].join("\n"),
    {
      label: "implementation-agent",
      role: "implementation-agent",
      model: "sonnet",
      sandbox: "workspace-write",
      tools: ["Read", "Grep", "Edit", "Write", "Bash"],
    },
  );

  await ctx.phase("Verify");
  const verification = await ctx.agent<string>(
    [
      "You are an independent QA verifier. Do not make product edits.",
      "Inspect the current source and generated HTML.",
      "Run `node --run build`, `node --run test`, and `node --run insights-site`.",
      "Use only repository-local commands and relative paths. Do not run broad filesystem searches.",
      "Reject if the selected-run HTML still exposes raw telemetry/corpus as the primary default experience.",
      "Reject if any <details> block is open by default.",
      "Reject if the target run cannot be selected or if the target run's product story is missing.",
      "Return PASS or FAIL, concrete evidence, commands run, and remaining risks.",
      "",
      JSON.stringify({ targetRun, implementation }),
    ].join("\n"),
    {
      label: "qa-verifier",
      role: "qa-verifier",
      model: "haiku",
      sandbox: "workspace-write",
      tools: ["Read", "Grep", "Bash"],
    },
  );

  await ctx.phase("Report");
  const report = {
    sitePath,
    dataPath,
    targetRun,
    brief,
    product,
    informationDesign,
    frontend,
    direction,
    implementation,
    verification,
  };
  const artifact = await ctx.artifact("product-html-redesign-report", report);
  return {
    targetRun,
    artifact: artifact.path,
    implementation,
    verification,
  };
}
