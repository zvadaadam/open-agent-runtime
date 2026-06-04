export const meta = {
  name: "autoresearcher-loop",
  description: "Karpathy-style bounded research loop: propose experiments, measure one objective, keep improvements, repeat.",
  inputs: {
    topic: "Research target or system to improve",
    iterations: "Number of improvement rounds",
    population: "Candidates per round",
    baselineMetric: "Starting objective metric. Lower is better.",
    minDelta: "Minimum improvement required to accept a candidate.",
  },
  phases: ["Program", "Propose", "Evaluate", "Keep Or Revert", "Report"],
};

export default async function run(ctx: {
  args: Record<string, string>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  agent<T = unknown>(prompt: string, options?: { label?: string; role?: string; sandbox?: "read-only" | "workspace-write" | "full-access" }): Promise<T>;
  parallel<T>(tasks: Array<() => Promise<T>>, options?: { concurrency?: number }): Promise<T[]>;
  artifact(name: string, value: unknown): Promise<{ name: string; path: string }>;
}) {
  const topic = ctx.args.topic ?? "Open Agent Workflow workflow quality";
  const iterations = clamp(intArg(ctx.args.iterations, 3), 1, 8);
  const population = clamp(intArg(ctx.args.population, 3), 1, 6);
  const minDelta = numberArg(ctx.args.minDelta, 0.005);
  const baselineMetric = numberArg(ctx.args.baselineMetric, 2.5);
  const experimentBudget = ctx.args.experimentBudget ?? "fixed simulated 5 minute budget";

  await ctx.phase("Program");
  await ctx.log(`Starting autoresearcher loop for ${topic}`);
  const program = {
    topic,
    pattern: "bounded autonomous research loop",
    editableSurface: "candidate proposal only; the harness owns scoring and keep/revert",
    objective: "Minimize the metric. Lower is better.",
    experimentBudget,
    iterations,
    population,
    minDelta,
    guardrails: [
      "One objective metric per candidate.",
      "Every round has a comparable fixed budget.",
      "Only accepted candidates update the incumbent.",
      "Rejected candidates stay in the research log.",
      "Final output must be reviewable by a human.",
    ],
  };
  await ctx.artifact("autoresearch-program", program);

  let incumbent = {
    round: 0,
    candidate: 0,
    title: "baseline",
    proposal: "Human-provided baseline. No agent experiment accepted yet.",
    metric: roundMetric(baselineMetric),
    delta: 0,
    accepted: true,
    critic: "baseline",
  };
  const rounds: Array<{
    round: number;
    incumbentBefore: typeof incumbent;
    candidates: Array<typeof incumbent>;
    winner: typeof incumbent;
    accepted: boolean;
  }> = [];

  for (let round = 1; round <= iterations; round += 1) {
    await ctx.phase(`Propose ${round}`);
    const candidates = await ctx.parallel(
      range(population).map((candidate) => async () =>
        ctx.agent<string>(
          [
            "You are one autonomous research worker inside an AutoResearch-style loop.",
            `Research target: ${topic}`,
            `Current incumbent metric: ${incumbent.metric}. Lower is better.`,
            `Fixed experiment budget: ${experimentBudget}.`,
            "Propose exactly one bounded experiment that could improve the metric.",
            "Include: title, hypothesis, one-file change plan, expected metric movement, and failure mode.",
            "Do not claim success. This worker only proposes the experiment.",
          ].join("\n"),
          {
            label: `proposal-r${round}-c${candidate + 1}`,
            role: "research-worker",
            sandbox: "read-only",
          },
        ),
      ),
      { concurrency: population },
    );

    await ctx.phase(`Evaluate ${round}`);
    const evaluated = await ctx.parallel(
      candidates.map((proposal, index) => async () => {
        const measuredMetric = simulateMetric(topic, proposal, incumbent.metric, round, index);
        const delta = roundMetric(incumbent.metric - measuredMetric);
        const critic = await ctx.agent<string>(
          [
            "You are the evaluator in an AutoResearch-style loop.",
            `Research target: ${topic}`,
            `Candidate ${index + 1} proposal:`,
            proposal,
            "",
            `Measured objective metric after fixed budget: ${measuredMetric}. Lower is better.`,
            `Incumbent before this candidate: ${incumbent.metric}.`,
            "Judge whether the result is plausible, identify one confound, and say whether you would keep or revert.",
          ].join("\n"),
          {
            label: `evaluator-r${round}-c${index + 1}`,
            role: "experiment-evaluator",
            sandbox: "read-only",
          },
        );

        return {
          round,
          candidate: index + 1,
          title: `round-${round}-candidate-${index + 1}`,
          proposal,
          metric: measuredMetric,
          delta,
          accepted: false,
          critic,
        };
      }),
      { concurrency: population },
    );

    evaluated.sort((left, right) => left.metric - right.metric || left.candidate - right.candidate);
    const winner = evaluated[0] ?? incumbent;
    const accepted = winner.metric < incumbent.metric - minDelta;

    await ctx.phase(`Keep Or Revert ${round}`);
    await ctx.log(
      accepted
        ? `Accepted round ${round} candidate ${winner.candidate}: ${incumbent.metric} -> ${winner.metric}`
        : `Rejected round ${round}: best candidate ${winner.metric} did not beat ${incumbent.metric} by ${minDelta}`,
    );

    const incumbentBefore = incumbent;
    if (accepted) {
      incumbent = { ...winner, accepted: true };
    }

    const roundRecord = {
      round,
      incumbentBefore,
      candidates: evaluated,
      winner,
      accepted,
    };
    rounds.push(roundRecord);
    await ctx.artifact(`autoresearch-round-${round}`, roundRecord);
  }

  await ctx.phase("Report");
  const final = await ctx.agent<string>(
    [
      "You are the research director summarizing an AutoResearch-style run.",
      `Research target: ${topic}`,
      `Baseline metric: ${baselineMetric}`,
      `Final incumbent metric: ${incumbent.metric}`,
      `Accepted improvements: ${rounds.filter((round) => round.accepted).length}`,
      "Write a concise report with: best idea, rejected idea pattern, what to try next, and what evidence to verify before trusting this run.",
      `Research log JSON: ${JSON.stringify({ program, incumbent, rounds })}`,
    ].join("\n"),
    {
      label: "research-director",
      role: "research-director",
      sandbox: "read-only",
    },
  );

  const artifact = await ctx.artifact("autoresearch-report", {
    program,
    baselineMetric,
    finalMetric: incumbent.metric,
    improvement: roundMetric(baselineMetric - incumbent.metric),
    acceptedRounds: rounds.filter((round) => round.accepted).length,
    incumbent,
    rounds,
    final,
  });

  return {
    topic,
    baselineMetric,
    finalMetric: incumbent.metric,
    improvement: roundMetric(baselineMetric - incumbent.metric),
    acceptedRounds: rounds.filter((round) => round.accepted).length,
    totalCandidates: iterations * population,
    artifact: artifact.path,
    final,
  };
}

function intArg(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function numberArg(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function range(length: number): number[] {
  const out: number[] = [];
  for (let index = 0; index < length; index += 1) {
    out.push(index);
  }
  return out;
}

function simulateMetric(topic: string, proposal: string, incumbentMetric: number, round: number, candidate: number): number {
  const raw = stableHash(`${topic}|${proposal}|${round}|${candidate}`);
  const exploration = ((raw % 900) - 450) / 10000;
  const roundPressure = 0.018 + round * 0.004;
  const candidatePenalty = candidate * 0.002;
  return roundMetric(incumbentMetric - roundPressure + exploration + candidatePenalty);
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function roundMetric(value: number): number {
  return Math.round(value * 10000) / 10000;
}
