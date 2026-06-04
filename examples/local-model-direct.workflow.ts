export const meta = {
  name: "local-model-direct",
  description: "Runs direct local-model workers through the Ollama adapter.",
  phases: ["Plain Text", "Structured JSON", "Evidence"],
};

const localJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sentinel", "summary", "ready"],
  properties: {
    sentinel: { type: "string" },
    summary: { type: "string" },
    ready: { type: "boolean" },
  },
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: { label?: string; role?: string; schema?: unknown }): Promise<T>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
}) {
  const topic = ctx.args.topic ?? "local Open Agent Worfklow workflows";
  const sentinel = ctx.args.sentinel ?? "LOCAL_AGENT_RUNTIME_OK";

  await ctx.phase("Plain Text");
  await ctx.log("Calling one local model worker through Ollama.");
  const answer = await ctx.agent<string>(
    [
      `Return exactly one sentence about ${topic}.`,
      `Include this sentinel token exactly once: ${sentinel}.`,
    ].join(" "),
    { label: "local-text-worker", role: "local-model smoke worker" },
  );

  await ctx.phase("Structured JSON");
  const structured = await ctx.agent<{ sentinel: string; summary: string; ready: boolean }>(
    [
      `Summarize whether a direct local Ollama /api/chat worker can participate in Open Agent Worfklow workflows about ${topic}.`,
      "Do not describe this as an OpenAI-compatible endpoint.",
      `Set sentinel to exactly "${sentinel}" and ready to true.`,
    ].join(" "),
    { label: "local-json-worker", role: "structured local-model worker", schema: localJsonSchema },
  );

  await ctx.phase("Evidence");
  const matched = answer.includes(sentinel) && structured.sentinel === sentinel && structured.ready === true;
  const artifact = await ctx.artifact("local-model-proof", {
    topic,
    sentinel,
    answer,
    structured,
    matched,
  });

  return {
    topic,
    sentinel,
    answer,
    structured,
    matched,
    artifact: artifact.path,
  };
}
