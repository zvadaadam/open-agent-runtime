export const meta = {
  name: "child-check",
  description: "Small nested workflow used by the smoke harness to prove workflow() execution.",
  phases: ["Child Check"],
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: { label?: string }): Promise<T>;
}) {
  const topic = ctx.args.topic ?? "Open Agent Workflow";
  await ctx.phase("Child Check");
  const check = await ctx.agent<string>(
    `Run a nested harness check for ${topic} and confirm the parent workflow can compose child workflows.`,
    { label: "child-workflow-check" },
  );
  return { check };
}
