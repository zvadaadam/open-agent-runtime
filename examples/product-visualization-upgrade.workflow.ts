export const meta = {
  name: "product-visualization-upgrade",
  description: "Fan-out product/design/technical review for upgrading the workflow insights UI.",
  inputs: {
    sitePath: "Path to generated workflow-insights.html",
    dataPath: "Path to generated workflow-insights-data.json",
    brief: "Product upgrade brief",
  },
  phases: ["Context", "Fan Out Review", "Synthesize Upgrade Brief"],
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: { label?: string; role?: string; sandbox?: "read-only" | "workspace-write" | "full-access"; tools?: string[] }): Promise<T>;
  parallel<T>(tasks: Array<() => Promise<T>>, options?: { concurrency?: number }): Promise<T[]>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
}) {
  const sitePath = ctx.args.sitePath ?? "site/workflow-insights.html";
  const dataPath = ctx.args.dataPath ?? "site/workflow-insights-data.json";
  const brief = ctx.args.brief ?? "Make the workflow run visualization feel product-centric: outcome first, decision loop second, raw trace last.";
  const sharedPrompt = [
    `Current HTML: ${sitePath}`,
    `Current data JSON: ${dataPath}`,
    `Upgrade brief: ${brief}`,
    "",
    "Use local read tools to inspect those files. Do not edit files.",
    "Return concrete recommendations, not generic dashboard advice.",
  ].join("\n");

  await ctx.phase("Context");
  await ctx.log(`Reviewing ${sitePath} and ${dataPath}`);

  await ctx.phase("Fan Out Review");
  const [product, design, technical] = await ctx.parallel([
    () => ctx.agent<string>(
      [
        "You are the product lead for Open Agent Worfklow.",
        "The user dislikes the current HTML because it feels observability-heavy and not product-centric.",
        "Define the ideal user story, information hierarchy, success criteria, and what should be removed or deprioritized.",
        sharedPrompt,
      ].join("\n"),
      {
        label: "product-lead",
        role: "product-lead",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
    () => ctx.agent<string>(
      [
        "You are the design lead.",
        "Critique the current visualization for hierarchy, density, visual affordances, labels, and scannability.",
        "Propose a product-quality layout that explains workflow outcomes before raw internals.",
        sharedPrompt,
      ].join("\n"),
      {
        label: "design-lead",
        role: "design-lead",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
    () => ctx.agent<string>(
      [
        "You are the technical lead.",
        "Inspect the data model and renderer. Identify the smallest high-leverage implementation path.",
        "Call out risks, test strategy, and what can be computed from artifacts instead of only events.",
        sharedPrompt,
      ].join("\n"),
      {
        label: "technical-lead",
        role: "technical-lead",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
  ], { concurrency: 3 });

  await ctx.phase("Synthesize Upgrade Brief");
  const synthesis = await ctx.agent<string>(
    [
      "You are the implementation lead synthesizing product, design, and technical feedback.",
      "Produce a build brief with exactly these sections:",
      "1. Product promise",
      "2. New first-screen structure",
      "3. Data additions needed",
      "4. Implementation checklist",
      "5. Acceptance checks",
      "",
      JSON.stringify({ product, design, technical }),
    ].join("\n"),
    {
      label: "implementation-brief",
      role: "implementation-lead",
      sandbox: "read-only",
      tools: [],
    },
  );

  const artifact = await ctx.artifact("product-visualization-upgrade-brief", {
    sitePath,
    dataPath,
    brief,
    product,
    design,
    technical,
    synthesis,
  });

  return {
    sitePath,
    dataPath,
    synthesis,
    artifact: artifact.path,
  };
}
