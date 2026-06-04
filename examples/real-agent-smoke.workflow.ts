export const meta = {
  name: "real-agent-smoke",
  description: "Runs one real adapter worker and writes inspectable proof artifacts.",
  phases: ["Real Worker", "Evidence"],
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: { label?: string; sandbox?: "read-only" }): Promise<T>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
}) {
  const sentinel = ctx.args.sentinel ?? "AGENT_RUNTIME_REAL_SMOKE_OK";
  await ctx.phase("Real Worker");
  await ctx.log("Launching one real coding-agent backend through Open Agent Workflow.");
  const finalText = await ctx.agent<string>(
    `Return exactly this single line and nothing else: ${sentinel}`,
    { label: "real-backend-sentinel", sandbox: "read-only" },
  );

  await ctx.phase("Evidence");
  const artifact = await ctx.artifact("real-agent-proof", {
    sentinel,
    finalText,
    matched: finalText.trim() === sentinel,
  });

  return {
    sentinel,
    finalText,
    matched: finalText.trim() === sentinel,
    artifact: artifact.path,
  };
}
