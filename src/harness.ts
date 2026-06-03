import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

import type { HarnessModule } from "./types.js";

export async function loadHarness(harnessPath: string): Promise<HarnessModule> {
  const resolved = path.resolve(harnessPath);
  const source = await readFile(resolved, "utf8");

  if (/^\s*import\s/m.test(source) || /\bimport\s*\(/.test(source)) {
    throw new Error("Harness imports are disabled in the restricted VM. Use the injected workflow context.");
  }

  if (/\brequire\s*\(/.test(source)) {
    throw new Error("Harness require() calls are disabled in the restricted VM. Use the injected workflow context.");
  }

  const transformed = transformHarnessSource(source);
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

  const context = vm.createContext({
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

  const script = new vm.Script(wrapped, {
    filename: resolved,
  });
  const result = (await script.runInContext(context, { timeout: 1000 })) as HarnessModule;
  validateHarness(result);
  return result;
}

function transformHarnessSource(source: string): string {
  return source
    .replace(/\bexport\s+const\s+meta\s*=/, "const meta =")
    .replace(/\bexport\s+default\s+async\s+function\s+run\s*\(/, "async function run(")
    .replace(/\bexport\s+default\s+function\s+run\s*\(/, "function run(");
}

function validateHarness(value: HarnessModule): void {
  if (!value.meta || typeof value.meta.name !== "string" || typeof value.meta.description !== "string") {
    throw new Error("Harness meta must include string name and description");
  }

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

function createDisabledDate(): DateConstructor {
  function DisabledDate(): never {
    throw new Error("Date is disabled in workflow harnesses. Pass timestamps through args.");
  }
  Object.defineProperty(DisabledDate, "now", {
    value: () => {
      throw new Error("Date.now() is disabled in workflow harnesses. Pass timestamps through args.");
    },
  });
  return DisabledDate as unknown as DateConstructor;
}
