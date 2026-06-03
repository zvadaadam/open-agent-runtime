export const meta = {
  name: "product-casefile-test-hardening",
  description: "Workflow-owned hardening pass for case-file HTML ordering tests.",
  inputs: {
    repoRoot: "Repository root for agent orientation",
  },
  phases: ["Implement Test Hardening", "Verify", "Report"],
};

type WorkflowContextLike = {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: {
    label?: string;
    role?: string;
    sandbox?: "read-only" | "workspace-write" | "full-access";
  }): Promise<T>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
};

export default async function run(ctx: WorkflowContextLike) {
  const repoRoot = ctx.args.repoRoot ?? ".";
  const guardrails = [
    `Repository root/current working directory: ${repoRoot}`,
    "Use only relative repository paths.",
    "Do not search outside the repository. Use rg inside the repository only.",
  ].join("\n");

  await ctx.phase("Implement Test Hardening");
  await ctx.log("Hardening case-file ordering tests to use body markup markers.");

  const implementation = await ctx.agent<string>(
    [
      "You are the implementation agent. Edit only tests/insights.test.ts unless a build error proves another file is required.",
      "Problem: some tests assert HTML ordering with html.indexOf(\"product-hero\") / html.indexOf(\"case-file\"), which can match CSS class definitions in <style> before body markup.",
      "Harden the tests so ordering checks use body/markup-specific markers, for example `<div class=\"product-hero\">`, `<section class=\"case-file\"`, `<div class=\"decision-board\">`, `<div class=\"workflow-evidence\">`, and `<details class=\"trace-details\">`.",
      "A small local helper inside tests/insights.test.ts is acceptable, such as indexOfRequired(html, marker).",
      "Keep the same behavioral assertions: case-file after product hero, before decision board, before workflow evidence, and product hero before trace details.",
      "Run `node --run build`, `node --run test`, and `node --run insights-site`.",
      "Return files changed, summary, commands, and caveats.",
      guardrails,
    ].join("\n"),
    { label: "test-hardener", role: "implementation-agent", sandbox: "workspace-write" },
  );

  await ctx.phase("Verify");
  const verification = await ctx.agent<string>(
    [
      "You are the verifier. Do not edit files.",
      "Run `node --run build`, `node --run test`, and `node --run insights-site`.",
      "Inspect tests/insights.test.ts and confirm case-file ordering assertions use markup-specific strings, not bare class-name indexOf checks.",
      "Return PASS or FAIL with evidence.",
      guardrails,
    ].join("\n"),
    { label: "test-hardening-verifier", role: "qa-verifier", sandbox: "workspace-write" },
  );

  await ctx.phase("Report");
  const artifact = await ctx.artifact("product-casefile-test-hardening-report", {
    implementation,
    verification,
  });

  return {
    artifact: artifact.path,
    implementation,
    verification,
  };
}
