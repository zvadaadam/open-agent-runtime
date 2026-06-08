import { mkdir, readFile, writeFile, appendFile, readdir } from "node:fs/promises";
import path from "node:path";

import type { Json, TimedWorkflowEvent } from "@zvadaadam/agent-workflow-core";

export interface JournalResult {
  type: "agent_result";
  stepKey: string;
  taskId: string;
  label: string;
  result: {
    returnValue: unknown;
    finalText: string;
    structured?: unknown;
    usage?: Record<string, number>;
  };
}

export type JournalEntry =
  | { type: "agent_started"; stepKey: string; taskId: string; label: string; promptHash: string }
  | JournalResult;

export class RunStore {
  readonly runDir: string;
  readonly eventsPath: string;
  readonly journalPath: string;
  readonly artifactsDir: string;
  readonly summaryPath: string;

  private seq = 0;
  private artifactIndex = 0;

  constructor(runDir: string) {
    this.runDir = runDir;
    this.eventsPath = path.join(runDir, "events.jsonl");
    this.journalPath = path.join(runDir, "journal.jsonl");
    this.artifactsDir = path.join(runDir, "artifacts");
    this.summaryPath = path.join(runDir, "summary.json");
  }

  async init(): Promise<void> {
    await mkdir(this.artifactsDir, { recursive: true });
    this.seq = await this.currentEventCount();
    this.artifactIndex = await this.currentArtifactCount();
  }

  async emit(event: TimedWorkflowEvent["event"]): Promise<TimedWorkflowEvent> {
    const record: TimedWorkflowEvent = {
      seq: ++this.seq,
      time: new Date().toISOString(),
      event,
    };
    await appendJsonl(this.eventsPath, record);
    return record;
  }

  async journal(entry: JournalEntry): Promise<void> {
    await appendJsonl(this.journalPath, entry);
  }

  async loadJournalResults(): Promise<Map<string, JournalResult>> {
    const entries = await readJsonl<JournalEntry>(this.journalPath);
    const results = new Map<string, JournalResult>();
    for (const entry of entries) {
      if (entry.type === "agent_result") {
        results.set(entry.stepKey, entry);
      }
    }
    return results;
  }

  async writeArtifact(name: string, value: Json | string): Promise<string> {
    const safeName = sanitizeFileName(name);
    const isString = typeof value === "string";
    const artifactIndex = ++this.artifactIndex;
    const fileName = `${String(artifactIndex).padStart(4, "0")}-${safeName}.${isString ? "txt" : "json"}`;
    const artifactPath = path.join(this.artifactsDir, fileName);
    const content = isString ? value : stringifyJson(value, `Artifact ${name}`);
    await writeFile(artifactPath, `${content}\n`, "utf8");
    return artifactPath;
  }

  async writeSummary(summary: unknown): Promise<void> {
    await writeFile(this.summaryPath, `${stringifyJson(summary, "Run summary")}\n`, "utf8");
  }

  private async currentEventCount(): Promise<number> {
    const events = await readJsonl<TimedWorkflowEvent>(this.eventsPath);
    return events.length;
  }

  private async currentArtifactCount(): Promise<number> {
    try {
      return (await readdir(this.artifactsDir)).length;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return 0;
      }
      throw error;
    }
  }
}

export async function readJsonl<T>(filePath: string): Promise<T[]> {
  let content: string;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }

  return content
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as T);
}

async function appendJsonl(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  assertJsonPersistable(value, `JSONL record for ${path.basename(filePath)}`);
  await appendFile(filePath, `${JSON.stringify(value)}\n`, "utf8");
}

function sanitizeFileName(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean.length > 0 ? clean : "artifact";
}

function stringifyJson(value: unknown, label: string): string {
  assertJsonPersistable(value, label);
  return JSON.stringify(value, null, 2);
}

export function assertJsonPersistable(value: unknown, label = "Value"): asserts value is Json {
  const seen = new WeakSet<object>();

  function visit(current: unknown, currentPath: string): void {
    if (current === null) {
      return;
    }

    if (typeof current === "string" || typeof current === "boolean") {
      return;
    }

    if (typeof current === "number") {
      if (!Number.isFinite(current)) {
        throw new Error(`${label} is not JSON-serializable: ${currentPath} must be a finite number`);
      }
      return;
    }

    if (Array.isArray(current)) {
      if (seen.has(current)) {
        throw new Error(`${label} is not JSON-serializable: ${currentPath} contains a circular reference`);
      }
      seen.add(current);
      current.forEach((item, index) => visit(item, `${currentPath}[${index}]`));
      seen.delete(current);
      return;
    }

    if (typeof current === "object") {
      if (seen.has(current)) {
        throw new Error(`${label} is not JSON-serializable: ${currentPath} contains a circular reference`);
      }

      if (Object.prototype.toString.call(current) !== "[object Object]") {
        throw new Error(`${label} is not JSON-serializable: ${currentPath} must be a plain object`);
      }

      seen.add(current);
      for (const [key, nested] of Object.entries(current as Record<string, unknown>)) {
        visit(nested, `${currentPath}.${key}`);
      }
      seen.delete(current);
      return;
    }

    throw new Error(`${label} is not JSON-serializable: ${currentPath} cannot be ${typeof current}`);
  }

  visit(value, "$");
}
