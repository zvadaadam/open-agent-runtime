import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

import { sha256 } from "@zvadaadam/agent-workflow-core";
import type { HarnessModule } from "@zvadaadam/agent-workflow-core";

import { parseHarnessSource, validateWorkflowMeta } from "./harness-parser.js";

export async function loadHarness(harnessPath: string): Promise<HarnessModule> {
  const resolved = path.resolve(harnessPath);
  const source = await readFile(resolved, "utf8");
  const { transformed } = parseHarnessSource(source);
  const sourceHash = sha256(source);
  const wrapped = `
    (async () => {
      ${transformed}
      if (typeof meta === "undefined") {
        throw new Error("Harness must export const meta");
      }
      if (typeof run !== "function") {
        throw new Error("Harness must export default function run(ctx)");
      }
      return { meta, run };
    })()
  `;

  const script = new vm.Script(wrapped, { filename: resolved });
  const result = await withTimeout(
    script.runInContext(createHarnessVmContext(), { timeout: 1000 }) as PromiseLike<
      Omit<HarnessModule, "sourceHash" | "sourcePath">
    >,
    1000,
    `Timed out loading workflow harness ${resolved}`,
  );
  const harness = {
    ...result,
    sourceHash,
    sourcePath: resolved,
  };
  validateHarness(harness);
  return harness;
}

async function withTimeout<T>(value: PromiseLike<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(value),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function createHarnessVmContext(): vm.Context {
  return vm.createContext({
    console: Object.freeze({
      log: (...values: unknown[]) => values,
      error: (...values: unknown[]) => values,
      warn: (...values: unknown[]) => values,
    }),
    JSON,
    structuredClone,
    Math: createDeterministicMath(),
    Date: createDisabledDate(),
    setTimeout,
    clearTimeout,
    Promise,
  });
}

function validateHarness(value: HarnessModule): void {
  validateWorkflowMeta(value.meta);

  if (typeof value.run !== "function") {
    throw new Error("Harness default export must be a run(ctx) function");
  }
}

function createDeterministicMath(): Math {
  const deterministicMath = Object.create(Math) as Math;
  Object.defineProperty(deterministicMath, "random", {
    value: () => {
      throw new Error("Math.random() is disabled in workflow harnesses. Pass randomness through args.");
    },
  });
  return deterministicMath;
}

function createDisabledDate() {
  function DisabledDate(): never {
    throw new Error("Date is disabled in workflow harnesses. Pass timestamps through args.");
  }
  Object.defineProperty(DisabledDate, "now", {
    value: () => {
      throw new Error("Date.now() is disabled in workflow harnesses. Pass timestamps through args.");
    },
  });
  return DisabledDate;
}
