import { readFileSync } from "node:fs";
import path from "node:path";

import { createLocalWorkflowRunApi } from "@zvadaadam/agent-workflow-server";

export function createConsoleRunApi() {
  return createLocalWorkflowRunApi({
    workspaceRoot: findWorkspaceRoot(),
    ...(process.env.AGENT_WORKFLOW_RUNTIME_ROOT
      ? { runtimeRoot: process.env.AGENT_WORKFLOW_RUNTIME_ROOT }
      : {}),
  });
}

export function jsonResponse(value: unknown, init: ResponseInit = {}): Response {
  return new Response(`${JSON.stringify(value, null, 2)}\n`, {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...init.headers,
    },
  });
}

export function notFound(message: string): Response {
  return jsonResponse({ error: message }, { status: 404 });
}

export function badRequest(message: string): Response {
  return jsonResponse({ error: message }, { status: 400 });
}

function findWorkspaceRoot(): string {
  if (process.env.AGENT_WORKFLOW_WORKSPACE_ROOT) {
    return path.resolve(process.env.AGENT_WORKFLOW_WORKSPACE_ROOT);
  }

  let current = process.cwd();
  for (;;) {
    const packagePath = path.join(current, "package.json");
    try {
      const parsed = JSON.parse(readFileSync(packagePath, "utf8")) as { name?: string };
      if (parsed.name === "open-agent-workflow") {
        return current;
      }
    } catch {
      // Keep walking until a package boundary is found or the filesystem root is reached.
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return process.cwd();
    }
    current = parent;
  }
}
