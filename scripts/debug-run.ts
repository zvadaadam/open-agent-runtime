import path from "node:path";
import { fileURLToPath } from "node:url";

import { diagnoseRun, formatRunDebugReport, selectDebugRun } from "@zvadaadam/agent-workflow-server";
import { collectWorkflowInsights } from "@zvadaadam/agent-workflow-server";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");

const args = process.argv.slice(2);
const json = args.includes("--json");
const list = args.includes("--list");
const all = args.includes("--all");
const runtimeRoot = valueAfter(args, "--runtime-root");
const runId = args.find((arg) => !arg.startsWith("--") && !args[args.indexOf(arg) - 1]?.startsWith("--runtime-root"));

const report = await collectWorkflowInsights(runtimeRoot
  ? { workspaceRoot: projectRoot, runtimeRoot }
  : { workspaceRoot: projectRoot });

if (list) {
  for (const run of report.runs) {
    console.log(`${run.runId}\t${run.harness}\t${run.adapter}\t${run.events} events\t${run.agents.length} lanes`);
  }
  process.exit(0);
}

const selectedRuns = all ? report.runs : [selectDebugRun(report.runs, runId)].filter((run) => run !== undefined);

if (selectedRuns.length === 0) {
  console.error(`No workflow run found${runId ? ` for '${runId}'` : ""}.`);
  console.error("Available runs:");
  for (const run of report.runs) {
    console.error(`- ${run.runId} (${run.harness}, ${run.adapter})`);
  }
  process.exit(1);
}

if (json) {
  console.log(JSON.stringify({
    generatedAt: report.generatedAt,
    runs: selectedRuns.map((run) => ({
      runId: run.runId,
      harness: run.harness,
      adapter: run.adapter,
      runDir: run.runDir,
      debug: "debug" in run ? run.debug : diagnoseRun(run),
    })),
  }, null, 2));
} else {
  for (const run of selectedRuns) {
    process.stdout.write(formatRunDebugReport(run, report));
    if (selectedRuns.length > 1) process.stdout.write("\n");
  }
}

function valueAfter(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}
