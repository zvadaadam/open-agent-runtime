import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";

import { renderConsoleShell } from "./console-shell.js";
import { createLocalWorkflowRunApi, type WorkflowRunApi } from "./run-api.js";

export interface WorkflowRunServerOptions {
  workspaceRoot: string;
  runtimeRoot?: string;
  host?: string;
  port?: number;
  runApi?: WorkflowRunApi;
}

export interface WorkflowRunServer {
  host: string;
  port: number;
  url: string;
  urlForRun(runId?: string): string;
  close(): Promise<void>;
}

export async function startWorkflowRunServer(options: WorkflowRunServerOptions): Promise<WorkflowRunServer> {
  const workspaceRoot = path.resolve(options.workspaceRoot);
  const runtimeRoot = options.runtimeRoot === undefined ? undefined : path.resolve(workspaceRoot, options.runtimeRoot);
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 8766;
  const searchLimit = 20;
  const runApi = options.runApi ?? createLocalWorkflowRunApi({
    workspaceRoot,
    ...(runtimeRoot === undefined ? {} : { runtimeRoot }),
  });

  for (let offset = 0; offset <= searchLimit; offset += 1) {
    const port = requestedPort + offset;
    const requestContext = { runApi };
    const server = createServer((request, response) => {
      void handleRequest(request, response, requestContext).catch((error: unknown) => {
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    });

    try {
      await listen(server, host, port);
      const actualPort = boundPort(server, port);
      const url = `http://${host}:${actualPort}/runs`;
      return {
        host,
        port: actualPort,
        url,
        urlForRun(runId?: string) {
          return runId ? `${url}/${encodeURIComponent(runId)}` : url;
        },
        close() {
          return close(server);
        },
      };
    } catch (error) {
      await close(server).catch(() => undefined);
      if (!isAddressInUse(error) || offset === searchLimit) {
        throw error;
      }
    }
  }

  throw new Error(`Could not bind workflow server starting at ${host}:${requestedPort}`);
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  context: { runApi: WorkflowRunApi },
): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");

  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }

  if (url.pathname === "/" || url.pathname === "/workflow-insights.html") {
    response.writeHead(302, { Location: "/runs" });
    response.end();
    return;
  }

  if (url.pathname === "/runs" || /^\/runs\/[^/]+$/.test(url.pathname)) {
    sendHtml(response, renderConsoleShell());
    return;
  }

  if (url.pathname === "/api/insights") {
    const report = await context.runApi.getInsights();
    sendJson(response, 200, report);
    return;
  }

  if (url.pathname === "/api/runtime") {
    sendJson(response, 200, await context.runApi.getInfo());
    return;
  }

  const runMatch = url.pathname.match(/^\/api\/runs\/([^/]+)$/);
  if (runMatch?.[1]) {
    const runId = decodeURIComponent(runMatch[1]);
    const run = await context.runApi.getRun(runId);
    if (!run) {
      sendJson(response, 404, { error: `Run not found: ${runId}` });
      return;
    }
    sendJson(response, 200, run);
    return;
  }

  const eventsMatch = url.pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
  if (eventsMatch?.[1]) {
    const runId = decodeURIComponent(eventsMatch[1]);
    const after = Number.parseInt(url.searchParams.get("after") ?? "0", 10);
    const result = await context.runApi.getRunEvents(runId, { afterSeq: Number.isFinite(after) ? after : 0 });
    if (!result) {
      sendJson(response, 404, { error: `Run not found: ${runId}` });
      return;
    }
    sendJson(response, 200, result);
    return;
  }

  const artifactMatch = url.pathname.match(/^\/api\/runs\/([^/]+)\/artifacts\/([^/]+)$/);
  if (artifactMatch?.[1] && artifactMatch[2]) {
    const runId = decodeURIComponent(artifactMatch[1]);
    const seq = Number.parseInt(decodeURIComponent(artifactMatch[2]), 10);
    if (!Number.isFinite(seq)) {
      sendJson(response, 400, { error: "Artifact seq must be a number" });
      return;
    }

    const result = await context.runApi.getRunArtifact(runId, seq);
    if (!result) {
      sendJson(response, 404, { error: `Artifact not found for run: ${runId}` });
      return;
    }
    sendJson(response, 200, result);
    return;
  }

  const sourceMatch = url.pathname.match(/^\/api\/runs\/([^/]+)\/source$/);
  if (sourceMatch?.[1]) {
    const runId = decodeURIComponent(sourceMatch[1]);
    const result = await context.runApi.getRunSource(runId);
    if (!result) {
      sendJson(response, 404, { error: `Run not found: ${runId}` });
      return;
    }
    sendJson(response, 200, result);
    return;
  }

  const operationsMatch = url.pathname.match(/^\/api\/runs\/([^/]+)\/operations$/);
  if (operationsMatch?.[1]) {
    const runId = decodeURIComponent(operationsMatch[1]);
    const result = await context.runApi.getRunOperations(runId);
    if (!result) {
      sendJson(response, 404, { error: `Run not found: ${runId}` });
      return;
    }
    sendJson(response, 200, result);
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

function sendHtml(response: ServerResponse, html: string): void {
  response.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(html);
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(`${JSON.stringify(value, null, 2)}\n`);
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function boundPort(server: Server, fallback: number): number {
  const address = server.address();
  if (address && typeof address === "object") {
    return address.port;
  }
  return fallback;
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function isAddressInUse(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EADDRINUSE";
}
