# Workflow Authoring Patterns

Use this reference only when choosing or shaping an Open Agent Workflow harness.

## Pattern Selection

| Pattern | Use When | Shape |
| --- | --- | --- |
| Fan out and synthesize | Many files, many candidates, broad audits, research | map inputs to worker agents, then synthesize |
| Proposal then verification | Correctness matters and false positives are expensive | proposer workers, verifier worker, final report |
| Generate filter rank | Many possible answers or designs | generator workers, scoring worker, artifact with ranked choices |
| Tournament | Several strategies could solve the same problem | parallel attempts, judge comparison, winner output |
| Loop until done | Debugging or search with unknown number of attempts | bounded loop, stop condition, evidence artifact |
| Nested workflow | A subtask is reusable and deserves its own run evidence | `ctx.workflow(path, args)` |

## Prompt Shape

Good worker prompts are narrow:

```js
ctx.agent(
  [
    "Inspect apps/api for missing authorization checks.",
    "Focus only on route handlers.",
    "Return file path, function name, evidence, and false-positive risk.",
  ].join("\n"),
  { label: "routes-reviewer", sandbox: "read-only" },
)
```

Good verifier prompts attack evidence:

```js
ctx.agent(
  [
    "Review these candidate findings.",
    "Reject claims without direct file-path evidence.",
    "Keep only actionable issues and explain rejected false positives.",
    JSON.stringify(findings),
  ].join("\n\n"),
  { label: "verifier", sandbox: "read-only" },
)
```

## Fan-Out Template

```js
export const meta = {
  name: "security-review",
  description: "Review a codebase area with independent workers and verification.",
  phases: ["Map", "Review", "Verify", "Report"],
};

export default async function run(ctx) {
  const target = ctx.args.target ?? "src";
  const areas = ["auth", "inputs", "permissions"];

  await ctx.phase("Review");
  const reviews = await ctx.parallel(
    areas.map((area) => () =>
      ctx.agent(`Review ${target} for ${area} issues. Return evidence.`, {
        label: `${area}-reviewer`,
        sandbox: "read-only",
      }),
    ),
  );

  await ctx.phase("Verify");
  const verified = await ctx.agent(
    `Verify these findings and reject weak claims:\n${JSON.stringify(reviews)}`,
    { label: "verifier", sandbox: "read-only" },
  );

  await ctx.phase("Report");
  const artifact = await ctx.artifact("security-review", { target, reviews, verified });
  return { target, artifact: artifact.path, summary: verified };
}
```

## Loop Template

Use bounded loops. Never create unbounded workflows.

```js
export const meta = {
  name: "flaky-test-investigation",
  description: "Try bounded theories for a flaky test until one survives verification.",
  phases: ["Reproduce", "Investigate", "Report"],
};

export default async function run(ctx) {
  const test = ctx.args.test;
  const theories = [];

  await ctx.phase("Investigate");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const theory = await ctx.agent(
      `Attempt ${attempt + 1}: propose one root-cause theory for flaky test ${test}. Include evidence to gather.`,
      { label: `theory-${attempt + 1}`, sandbox: "read-only" },
    );
    theories.push(theory);
  }

  const artifact = await ctx.artifact("flaky-test-theories", { test, theories });
  return { test, artifact: artifact.path, theories };
}
```

## Common Failure Modes

- **Agentic laziness**: fix with explicit item lists and one worker per item or chunk.
- **Self-preferential bias**: fix with separate verifier agents.
- **Goal drift**: pass original constraints into every worker prompt.
- **Unreadable run**: add fewer, clearer phases and stable labels.
- **No durable evidence**: write artifacts for important findings.
