export const meta = {
  name: "runtime-package-code-review",
  description: "Fan-out AI code review for the Open Agent Workflow runtime package.",
  inputs: {
    package: "Package path to review.",
  },
  phases: ["Scope", "Parallel Review", "Synthesize", "Report"],
};

export default async function run(ctx) {
  const packagePath = ctx.args.package || "packages/runtime";
  const sharedBrief = [
    "You are a read-only code reviewer inside the Open Agent Workflow repository.",
    "Do not edit files. Do not run formatting or write commands.",
    "Review only this package and its direct tests unless you need nearby context:",
    packagePath,
    "Primary files to inspect:",
    "- packages/runtime/src/harness-parser.ts",
    "- packages/runtime/src/harness.ts",
    "- packages/runtime/src/runtime.ts",
    "- packages/runtime/src/store.ts",
    "- tests/runtime.test.ts",
    "",
    "Focus on issues that matter for actually running workflow harnesses.",
    "Return concise findings with severity, file references, and concrete fixes.",
  ].join("\n");

  await ctx.phase("Scope");
  await ctx.log("Review target: " + packagePath);

  await ctx.phase("Parallel Review");
  const reviews = await ctx.parallel(
    [
      () =>
        ctx.agent(
          [
            sharedBrief,
            "",
            "Lens: correctness.",
            "Look for execution bugs, race conditions, broken replay/cache behavior, bad error handling, and tests that miss important runtime behavior.",
          ].join("\n"),
          {
            label: "correctness-reviewer",
            role: "Runtime correctness reviewer",
            sandbox: "read-only",
          },
        ),
      () =>
        ctx.agent(
          [
            sharedBrief,
            "",
            "Lens: safety and boundaries.",
            "Look for overstated sandbox claims, unsafe VM/runtime assumptions, path handling risks, adapter boundary leaks, and dangerous edge cases.",
          ].join("\n"),
          {
            label: "safety-reviewer",
            role: "Runtime safety reviewer",
            sandbox: "read-only",
          },
        ),
      () =>
        ctx.agent(
          [
            sharedBrief,
            "",
            "Lens: maintainability.",
            "Look for abstraction problems, package boundary drift, confusing APIs, missing typed contracts, and complexity that will hurt cloud/local runtime evolution.",
          ].join("\n"),
          {
            label: "maintainability-reviewer",
            role: "Runtime maintainability reviewer",
            sandbox: "read-only",
          },
        ),
    ],
    { concurrency: 3 },
  );

  await ctx.phase("Synthesize");
  const synthesis = await ctx.agent(
    [
      "You are the lead reviewer synthesizing independent read-only reviews for " + packagePath + ".",
      "Deduplicate aggressively. Keep only high-confidence findings.",
      "If a finding is already fixed by the current code, drop it.",
      "Return:",
      "1. Verdict: does the runtime work for local MVP?",
      "2. Blocking issues, if any.",
      "3. Should-fix issues.",
      "4. Test gaps.",
      "5. What looks solid.",
      "",
      "Reviewer outputs:",
      "--- correctness ---",
      String(reviews[0]),
      "--- safety ---",
      String(reviews[1]),
      "--- maintainability ---",
      String(reviews[2]),
    ].join("\n"),
    {
      label: "lead-reviewer",
      role: "Lead runtime reviewer",
      sandbox: "read-only",
    },
  );

  await ctx.phase("Report");
  const artifact = await ctx.artifact("runtime-package-code-review", {
    packagePath,
    reviews,
    synthesis,
  });

  return {
    packagePath,
    artifact: artifact.path,
    synthesis,
  };
}
