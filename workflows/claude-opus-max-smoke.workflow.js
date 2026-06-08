export const meta = {
  name: "claude-opus-max-smoke",
  description: "Tiny smoke test for the Claude Code adapter with an explicit Opus model and max effort.",
  inputs: {
    topic: "Short topic for the Claude worker to inspect.",
  },
  phases: ["Probe", "Report"],
};

export default async function run(ctx) {
  const topic = ctx.args.topic || "Open Agent Workflow adapter smoke";

  await ctx.phase("Probe");
  const result = await ctx.agent(
    [
      "Return exactly two short bullets.",
      "Confirm that you are responding through Claude Code non-interactive mode.",
      "Then mention one thing this workflow runtime should verify next.",
      "Topic: " + topic,
    ].join("\n"),
    {
      label: "claude-opus-max-worker",
      role: "Smoke-test worker",
      sandbox: "read-only",
      tools: [],
    },
  );

  await ctx.phase("Report");
  const artifact = await ctx.artifact("claude-opus-max-smoke", {
    topic,
    result,
  });

  return {
    topic,
    result,
    artifact: artifact.path,
  };
}
