# Local-First, Cloud-Ready Runs

Open Agent Workflow treats a workflow run as the durable product object. The
same run shape should power local development and future hosted cloud runs. See
[package-architecture.md](package-architecture.md) for the workspace package
graph that enforces these boundaries.

## Runtime Boundary

The runtime executes a harness and writes append-only evidence:

- `events.jsonl`: ordered runtime, phase, agent, tool, artifact, and raw adapter
  events.
- `journal.jsonl`: cache/replay records for stable agent calls.
- `artifacts/`: durable files emitted by `ctx.artifact()`.
- `summary.json`: current run status and final result.

The current implementation writes those files under `.agent-runtime/runs`. That
path is a compatibility contract for local runs, not the only storage backend the
product should ever support.

## API Boundary

The server depends on `WorkflowRunApi`, not directly on the filesystem. The
local implementation reads `.agent-runtime` files and builds the same response
shape that a hosted service should eventually return:

- `getInsights()` returns the run list, totals, recommendations, diagnostics,
  and product view-models.
- `getInfo()` returns backend, storage, realtime, and mutation capability
  metadata for the run console.
- `getRun(runId)` returns one selected run.
- `getRunEvents(runId, { afterSeq })` returns incremental event updates.
- `getRunOperations(runId)` returns enabled and disabled run actions such as
  open console, events JSON, replay, cancel, and delete.

Future cloud support should add a cloud-backed `WorkflowRunApi` implementation
without changing the console routes or the CLI's local behavior.

## Console Boundary

`packages/server` exposes the local run API and a minimal `/runs` shell for CLI
compatibility. `apps/console` is the product surface: a TanStack Start app with
routes, components, Tailwind styling, Base UI primitives, and server routes that
read the same local `WorkflowRunApi`.

That lets the product evolve in stages:

1. Keep local `agent-workflow run --ui` and `agent-workflow serve` stable.
2. Keep `/api/*` as the contract between local files, cloud storage, and UI.
3. Grow `apps/console` against the same `/api/*` run contract.
4. Ship compiled console assets through the CLI package once the app path is
   ready to be embedded.

## TanStack Start Fit

TanStack Start fits the console because it is a full-stack React framework built
on TanStack Router and Vite, with server routes that map cleanly to the run API.
The current app keeps UI code in `apps/console` and leaves `packages/server`
small. The next production step is shipping the compiled console assets through
the CLI package.

## Reference Lessons

Trigger.dev is the reference for durable run operations: runs, replay, queues,
trace views, metadata, realtime updates, and cloud/self-hosted deployment.
Open Agent Workflow should borrow the run/trace mental model, not the full
distributed queue system before it is needed.

opencode is the reference for devtool product shape: separate core, server, CLI,
app, SDK, and UI packages; clean install paths; and a polished user-facing app.
Open Agent Workflow should borrow that separation and product care while staying
centered on agent workflow runs.

## Design Rule

Local and cloud should share one run model and one API contract. The storage
backend changes; the console and workflow semantics do not.
