export const meta = {
  name: "claude-live-progress",
  description: "Slow Claude-backed workflow for verifying active run visibility in the console.",
  inputs: {
    topic: "Short topic for the Claude worker.",
  },
  phases: ["Warmup", "Claude worker", "Cooldown", "Report"],
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function run(ctx) {
  const topic = ctx.args.topic || "Open Agent Workflow live progress";
  const warmupMs = Number(ctx.args.warmupMs || 20_000);
  const cooldownMs = Number(ctx.args.cooldownMs || 20_000);

  await ctx.phase("Warmup");
  await delay(warmupMs);

  await ctx.phase("Claude worker");
  const result = await ctx.agent(
    [
      "Return exactly three concise bullets.",
      "Explain what a workflow console should show while a run is active.",
      "Mention one thing that would make active runs easier to trust.",
      "Topic: " + topic,
    ].join("\n"),
    {
      label: "claude-live-worker",
      role: "Progress visibility reviewer",
      sandbox: "read-only",
      tools: [],
    },
  );

  await ctx.phase("Cooldown");
  await delay(cooldownMs);

  await ctx.phase("Report");
  const artifact = await ctx.artifact("claude-live-progress", {
    topic,
    result,
  });

  return {
    topic,
    result,
    artifact: artifact.path,
  };
}
