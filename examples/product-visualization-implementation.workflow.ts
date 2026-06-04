export const meta = {
  name: "product-visualization-implementation",
  description: "End-to-end workflow that reviews, implements, verifies, and reports a product-centric workflow insights UI change.",
  inputs: {
    sitePath: "Path to generated workflow-insights.html",
    dataPath: "Path to generated workflow-insights-data.json",
    targetRun: "Run id to keep selected during verification",
    brief: "Product implementation brief",
  },
  phases: ["Context", "Lead Fan Out", "Implement", "Verify", "Report"],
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
  const brief = ctx.args.brief ?? [
    "Make the workflow insights page prove the workflow process itself.",
    "Add a visible product-centric workflow evidence/provenance layer for the selected run.",
    "Keep outcome first, decision loop second, diagnostics third, and raw technical trace collapsed.",
    "The page should make it obvious which real adapter run produced the evidence and what verification passed.",
  ].join(" ");

  const sourceFiles = [
    "src/insights.ts",
    "src/index.ts",
    "tests/insights.test.ts",
    "examples/product-visualization-implementation.workflow.ts",
  ];

  const sharedContext = [
    `Generated site: ${sitePath}`,
    `Generated data: ${dataPath}`,
    `Target run: ${targetRun}`,
    `Brief: ${brief}`,
    `Relevant source files: ${sourceFiles.join(", ")}`,
    "Use repository-local evidence. Be concrete.",
  ].join("\n");

  await ctx.phase("Context");
  await ctx.log(`Preparing workflow-owned implementation for ${targetRun}`);

  await ctx.phase("Lead Fan Out");
  const [productLead, designLead, technicalLead] = await ctx.parallel([
    () => ctx.agent<string>(
      [
        "You are the product lead for Open Agent Worfklow.",
        "Inspect the current implementation and say what visible proof is still missing for a user who expects the workflow to own the work.",
        "Return a concise implementation acceptance checklist.",
        "Limit the answer to 8 bullets and cite exact files/functions where possible.",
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
        "You are the design lead.",
        "Inspect the current workflow insights UI source and recommend the smallest visual addition that improves trust without adding dashboard clutter.",
        "Prefer direct labels and compact evidence over decorative UI.",
        "Limit the answer to 6 bullets and cite exact UI placement.",
        sharedContext,
      ].join("\n"),
      {
        label: "design-lead",
        role: "design-lead",
        model: "haiku",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
    () => ctx.agent<string>(
      [
        "You are the technical lead.",
        "Inspect the current data model and renderer. Identify the safest edit path and tests for a workflow-owned UI implementation.",
        "Return concrete file/function targets.",
        "Limit the answer to 8 bullets and cite exact functions.",
        sharedContext,
      ].join("\n"),
      {
        label: "technical-lead",
        role: "technical-lead",
        model: "haiku",
        sandbox: "read-only",
        tools: ["Read", "Grep"],
      },
    ),
  ], { concurrency: 3 });

  await ctx.phase("Implement");
  const implementation = await ctx.agent<string>(
    [
      "You are the implementation agent inside Open Agent Worfklow. You are allowed to edit files.",
      "Implement the smallest durable change that satisfies the brief and lead feedback.",
      "",
      "Required implementation outcome:",
      "- The selected-run UI should include a compact workflow evidence/provenance layer near the outcome hero or decision loop.",
      "- It must be data-backed by existing run fields such as adapter, run id, artifacts, raw adapter events, agent completions, or Runtime Doctor facts.",
      "- Technical trace and corpus sections must remain collapsed by default.",
      "- Update tests or exported types if the public report shape changes.",
      "- Run `node --run build`, `node --run test`, and `node --run insights-site` before returning.",
      "",
      "Return a concise report with: files changed, what changed, verification commands, and any caveats.",
      "",
      JSON.stringify({ brief, productLead, designLead, technicalLead, sourceFiles }),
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
      "You are an independent verifier. Do not make product changes unless a trivial test expectation is clearly stale.",
      "Inspect the implementation agent's report and the current source.",
      "Run `node --run build`, `node --run test`, and `node --run insights-site`.",
      "Confirm whether the generated page data supports the target run and whether the UI now has workflow evidence/provenance before the raw trace.",
      "Return verdict, evidence, commands run, and remaining risks.",
      "",
      JSON.stringify({ targetRun, implementation }),
    ].join("\n"),
    {
      label: "verification-agent",
      role: "verification-agent",
      model: "haiku",
      sandbox: "workspace-write",
      tools: ["Read", "Grep", "Bash", "Edit"],
    },
  );

  await ctx.phase("Report");
  const report = {
    sitePath,
    dataPath,
    targetRun,
    brief,
    productLead,
    designLead,
    technicalLead,
    implementation,
    verification,
  };
  const artifact = await ctx.artifact("workflow-implementation-report", report);
  return {
    targetRun,
    artifact: artifact.path,
    implementation,
    verification,
  };
}
