export const WORKFLOW_AUTHORING_GUIDELINES = [
  "Use a workflow when the job is large, repetitive, parallel, adversarial, or needs independent verification.",
  "Start the harness with `export const meta = { name, description }`; this metadata must be a JSON-like literal and the first statement.",
  "`meta.phases` is optional documentation only. The console's live phase history comes from runtime `await ctx.phase(name)` calls.",
  "Write plain JavaScript harnesses for runtime execution. Do not use TypeScript syntax, imports, require(), Date.now(), Math.random(), or new Date().",
  "Use `ctx.parallel([...])` with thunks like `() => ctx.agent(...)`; do not pass already-started promises.",
  "Give every agent a short, stable label so traces, cache entries, and artifacts are easy to read.",
  "Use separate agents for proposal and verification when correctness matters.",
  "Use `schema` on `ctx.agent()` only with adapters that support structured output.",
  "Persist important evidence with `ctx.artifact(name, value)` instead of relying on final chat text.",
  "Return a compact structured final result. Await every `ctx.agent()`, `ctx.parallel()`, `ctx.pipeline()`, and `ctx.workflow()` call before returning.",
] as const;

export function formatWorkflowAuthoringGuide(): string {
  return [
    "Open Agent Workflow authoring guide",
    "",
    ...WORKFLOW_AUTHORING_GUIDELINES.map((line, index) => `${index + 1}. ${line}`),
  ].join("\n");
}
