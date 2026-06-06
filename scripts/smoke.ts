import { rm, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");
const cliPath = path.join(projectRoot, "packages/cli/dist/bin.js");
const harnessPath = path.join(distRoot, "examples/security-audit.workflow.js");
const runsRoot = path.join(projectRoot, ".agent-runtime/smoke-runs");
const runDir = path.join(runsRoot, "smoke");

await rm(runsRoot, { recursive: true, force: true });

runCli("first");
const firstSummary = await readSummary();
assert.ok(firstSummary.cacheMisses > 0, "first smoke run should execute mock agents");
assert.equal(firstSummary.cacheHits, 0, "first smoke run should not hit cache");

runCli("second");
const secondSummary = await readSummary();
assert.equal(secondSummary.cacheMisses, 0, "second smoke run should not call mock agents");
assert.equal(secondSummary.cacheHits, firstSummary.cacheMisses, "second smoke run should replay cached agent calls");

const artifacts = await readdir(path.join(runDir, "artifacts"));
assert.ok(artifacts.some((file) => file.includes("final-report")), "smoke run should write a final-report artifact");

console.log("smoke ok: CLI ran sample workflow, wrote artifacts, and replayed cached agent calls");

function runCli(label: string): void {
  const result = spawnSync(
    process.execPath,
    [
      cliPath,
      "run",
      harnessPath,
      "--runs-root",
      runsRoot,
      "--run-id",
      "smoke",
      "--arg",
      "topic=Open Agent Workflow",
      "--concurrency",
      "3",
      "--quiet",
    ],
    { cwd: projectRoot, encoding: "utf8" },
  );

  if (result.status !== 0) {
    throw new Error(`${label} CLI smoke run failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  }
}

async function readSummary(): Promise<{ cacheHits: number; cacheMisses: number }> {
  return JSON.parse(await readFile(path.join(runDir, "summary.json"), "utf8")) as {
    cacheHits: number;
    cacheMisses: number;
  };
}
