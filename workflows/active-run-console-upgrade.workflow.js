export const meta = {
  name: "active-run-console-upgrade",
  description: "Plan and verify console changes that make active workflow runs visible while they execute.",
  inputs: {
    target: "Console/runtime surface to improve.",
    holdMs: "Optional smoke-test delay before completion so the console can show a live run.",
  },
  phases: ["Inspect", "Design", "Verify", "Hold"],
};

export default async function run(ctx) {
  const target = ctx.args.target || "apps/console and packages/server";
  const holdMs = Math.min(Math.max(Number.parseInt(ctx.args.holdMs || "0", 10) || 0, 0), 60_000);
  const brief = [
    "Open Agent Workflow needs the web console to make active running workflows obvious.",
    "The implementation should stay MVP-clean: no fake controls, no dashboard bloat, no nested cards.",
    "Target:",
    target,
    "",
    "Desired behavior:",
    "- running workflows should appear quickly without manual refresh",
    "- active runs should be easy to find in the sidebar and runs table",
    "- completed runs should keep a lower polling cadence",
    "- the trace/detail page should keep updating while the selected run is active",
  ].join("\n");

  await ctx.phase("Inspect");
  const product = await ctx.agent(
    [
      brief,
      "",
      "Review the product behavior. Return a concise implementation checklist and any UX constraints.",
      "Do not edit files.",
    ].join("\n"),
    {
      label: "product-reviewer",
      role: "Product reviewer",
      sandbox: "read-only",
    },
  );

  await ctx.phase("Design");
  const engineering = await ctx.agent(
    [
      brief,
      "",
      "Review the code architecture. Return the minimal files/functions to change and test cases.",
      "Do not edit files.",
    ].join("\n"),
    {
      label: "engineering-reviewer",
      role: "Frontend/runtime engineer",
      sandbox: "read-only",
    },
  );

  await ctx.phase("Verify");
  const plan = await ctx.agent(
    [
      "Synthesize a minimal implementation plan for active running workflow visibility.",
      "",
      "Product review:",
      String(product),
      "",
      "Engineering review:",
      String(engineering),
      "",
      "Return only high-confidence steps and verification commands.",
    ].join("\n"),
    {
      label: "lead-synthesizer",
      role: "Lead reviewer",
      sandbox: "read-only",
    },
  );

  const artifact = await ctx.artifact("active-run-console-upgrade-plan", {
    target,
    product,
    engineering,
    plan,
  });

  if (holdMs > 0) {
    await ctx.phase("Hold");
    await ctx.log("Holding run open for console live-state verification.");
    await new Promise((resolve) => setTimeout(resolve, holdMs));
  }

  return {
    target,
    artifact: artifact.path,
    plan,
  };
}
