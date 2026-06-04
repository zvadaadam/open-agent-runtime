export const meta = {
  name: "mock-security-audit",
  description: "Demonstrates fan-out, verification, artifacts, and replay with the mock adapter.",
  inputs: {
    topic: "Subject to audit",
  },
  phases: ["Discover", "Review", "Verify", "Report"],
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: { label?: string; schema?: unknown }): Promise<T>;
  pipeline<T, U>(items: T[], ...stages: Array<(item: T | U, index: number) => Promise<U>>): Promise<U[]>;
  parallel<T>(tasks: Array<() => Promise<T>>): Promise<T[]>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
  workflow<T = unknown>(harnessPath: string, args?: Record<string, string>): Promise<T>;
}) {
  const topic = ctx.args.topic ?? "Open Agent Workflow";
  const childHarness = ctx.args.childHarness ?? "dist/examples/child-check.workflow.js";

  await ctx.phase("Discover");
  await ctx.log(`Discovering audit targets for ${topic}`);
  const inventory = await ctx.agent<{ items: string[] }>(
    `List three focused review targets for ${topic}.`,
    {
      label: "discover-targets",
      schema: {
        type: "object",
        properties: {
          items: { type: "array", items: { type: "string" } },
        },
        required: ["items"],
      },
    },
  );

  await ctx.phase("Review");
  const reviews = await ctx.pipeline(
    inventory.items,
    (item) =>
      ctx.agent<string>(
        `Review ${item} for risks in the Open Agent Workflow design. Return one concise finding.`,
        { label: `review-${item}` },
      ),
    (review) =>
      ctx.agent<string>(
        `Try to disprove or refine this finding before it reaches the report: ${review}`,
        { label: "verify-finding" },
      ),
  );

  await ctx.phase("Verify");
  const judges = await ctx.parallel([
    () => ctx.agent<string>(`Judge whether these reviews cover runtime determinism: ${JSON.stringify(reviews)}`, { label: "judge-determinism" }),
    () => ctx.agent<string>(`Judge whether these reviews cover adapter portability: ${JSON.stringify(reviews)}`, { label: "judge-adapters" }),
  ]);
  const childCheck = await ctx.workflow<{ check: string }>(childHarness, { topic });

  await ctx.phase("Report");
  const final = await ctx.agent<string>(
    `Synthesize a final audit report for ${topic} from ${JSON.stringify({ reviews, judges, childCheck })}.`,
    { label: "final-report" },
  );
  const artifact = await ctx.artifact("final-report", {
    topic,
    reviewedTargets: inventory.items,
    reviews,
    judges,
    childCheck,
    final,
  });

  return {
    topic,
    final,
    reviewedTargets: inventory.items.length,
    artifact: artifact.path,
  };
}
