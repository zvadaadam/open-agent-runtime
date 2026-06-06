# Open Agent Workflow

Open Agent Workflow is a portable workflow runtime for coding agents. This repo
proves the central loop without any external AI credentials: a harness runs in a
deterministic JavaScript VM, calls runtime primitives, dispatches worker calls
through a deterministic mock adapter, writes events and artifacts, and replays
cached agent results on an unchanged rerun. Harness code is trusted project
code; it is not isolated as an untrusted-code security sandbox.

## Requirements

- Node.js 24 or newer.
- Bun for dependency installation in this workspace. `npm install` should also
  work in environments that have npm.

## Validate

```bash
bun install
node --run validate
```

`validate` runs:

- `build`: TypeScript compilation.
- `test`: unit tests for harness execution, events, journal writes, artifacts,
  nested workflow composition, and replay.
- `smoke`: a CLI end-to-end run of the sample workflow twice. The first run
  executes mock agents, including a child workflow; the second run proves cached
  replay.

## Project Shape

Open Agent Workflow is now a workspace repo. The root is private; the
user-facing npm package remains `@zvadaadam/agent-workflow` in `packages/cli`,
with the `agent-workflow` binary.

```text
packages/core          shared event, run, insight, and diagnostic contracts
packages/sdk           defineWorkflow and harness-authoring helpers
packages/runtime       harness VM, scheduler primitives, journal, cache, store
packages/adapters      mock, Codex, Claude Code, and Ollama adapters
packages/server        run API, diagnostics, local filesystem backend
packages/cli           public package and agent-workflow command
apps/console           TanStack Start run console app
```

The dependency direction is intentionally one-way: app code consumes
API/contracts, while runtime execution never imports product UI.
See [docs/package-architecture.md](docs/package-architecture.md) for the package
graph and dependency rule.

## Run The Sample Workflow

```bash
node --run build
node packages/cli/dist/bin.js run dist/examples/security-audit.workflow.js \
  --runs-root .agent-runtime/demo-runs \
  --run-id demo \
  --arg "topic=Open Agent Workflow" \
  --concurrency 3
```

Inspect the run:

```text
.agent-runtime/demo-runs/demo/events.jsonl
.agent-runtime/demo-runs/demo/journal.jsonl
.agent-runtime/demo-runs/demo/artifacts/
.agent-runtime/demo-runs/demo/summary.json
```

Run the same command again with the same `--run-id` and arguments to see cached
agent calls instead of new mock-adapter work.

Print the harness authoring rules that should be given to coding agents:

```bash
node packages/cli/dist/bin.js guide
```

## Real Backend Smoke

The mock adapter keeps local validation fast and deterministic. To prove the
same harness path with a true coding-agent backend, run:

```bash
node --run real-smoke
```

`real-smoke` discovers Codex, launches `codex exec --json` through the
`CodexExecAdapter`, runs one tiny read-only harness worker, writes normal runtime
evidence, and asserts the run did not use the mock adapter. If Codex is missing
or not authenticated, the command fails with setup guidance instead of silently
passing.

Inspect the real run:

```text
.agent-runtime/real-smoke-runs/real-smoke/events.jsonl
.agent-runtime/real-smoke-runs/real-smoke/journal.jsonl
.agent-runtime/real-smoke-runs/real-smoke/artifacts/
.agent-runtime/real-smoke-runs/real-smoke/summary.json
```

Set `AGENT_RUNTIME_CODEX_BIN` if Codex is not on `PATH`.

## Direct Local Model Runs

Use the Ollama adapter when you want the harness runtime to call a local model
directly, without Codex or Claude Code in the middle:

```bash
ollama list
node --run build
node packages/cli/dist/bin.js run dist/examples/local-model-direct.workflow.js \
  --adapter ollama \
  --model gemma4:12b-mlx \
  --runs-root .agent-runtime/local-runs \
  --run-id local-direct \
  --ui
```

The adapter talks to `http://127.0.0.1:11434` by default, dispatches each
`ctx.agent()` call to `/api/chat`, captures the raw Ollama response in the event
log, and returns either plain text or parsed JSON when the harness supplies
`schema`.

Run the local end-to-end smoke:

```bash
node --run ollama-smoke
```

Useful environment variables:

```text
AGENT_RUNTIME_OLLAMA_BASE_URL=http://127.0.0.1:11434
AGENT_RUNTIME_OLLAMA_MODEL=gemma4:12b-mlx
AGENT_RUNTIME_OLLAMA_TIMEOUT_MS=120000
```

This is a direct model backend, not a coding-agent backend. It can participate
in workflows as a text or JSON worker, but it does not have shell, file-edit,
MCP, approval, or worktree powers.

See [docs/real-backend-notes.md](docs/real-backend-notes.md) for the reference
architecture notes behind this adapter choice.

## Local-First, Cloud-Ready Runs

Open Agent Workflow keeps local runs as the first-class development path while
using an API contract that can later sit behind hosted run storage. The local
server reads `.agent-runtime` through a `WorkflowRunApi`, and the run console
renders that API's `WorkflowInsightsReport`.

`apps/console` is the dedicated TanStack Start product surface. It consumes the
same `/api/*` run contract that a future cloud backend should expose, while
`packages/server` remains responsible for the local filesystem-backed API.

The live server exposes:

- `GET /api/runtime` for backend, storage, realtime, and run-action capability
  metadata.
- `GET /api/insights` for the run list and product-level summaries.
- `GET /api/runs/:runId` for one selected run.
- `GET /api/runs/:runId/events?after=:seq` for incremental trace updates.
- `GET /api/runs/:runId/operations` for enabled and disabled run actions.

See [docs/local-cloud-run-architecture.md](docs/local-cloud-run-architecture.md)
for the current runtime, API, and console boundaries.

## Run Console

Start a live localhost run console while a workflow runs:

```bash
node --run build
node packages/cli/dist/bin.js run dist/examples/security-audit.workflow.js \
  --adapter mock \
  --run-id live-demo \
  --arg "topic=Open Agent Workflow" \
  --ui
```

The CLI prints a run-specific URL such as:

```text
http://127.0.0.1:8766/runs/live-demo
```

The run console polls the runtime API, so the run appears as soon as
`summary.json` is created and updates while new events arrive. Use
`--ui-exit-on-complete` for CI or scripted checks that should not keep the
server open after the run finishes.

Serve existing run history without starting a workflow:

```bash
node packages/cli/dist/bin.js serve --port 8766
```

Useful live endpoints:

```text
/api/insights
/api/runs/<runId>
/api/runs/<runId>/events?after=<seq>
```

Run the product console directly during development:

```bash
node --run console:dev
```

Build it for production:

```bash
node --run console:build
```

Get the same diagnosis in the terminal:

```bash
node --run debug-run -- workflow-insights-review
node --run debug-run -- --list
node --run debug-run -- --json workflow-insights-review
```

If no run id is provided, `debug-run` chooses the most evidence-rich run.

## AutoResearcher Workflow

`examples/autoresearcher.workflow.ts` is a Karpathy-style autonomous research
loop adapted to this runtime. It keeps the important shape of
`karpathy/autoresearch`: a bounded program, fixed experiment budget, one
objective metric, candidate experiments, keep-or-revert decisions, and a final
research log. This MVP uses a deterministic simulated metric so the workflow can
run without a GPU; a real ML evaluator can replace that scoring function later.

Run the smoke:

```bash
node --run autoresearch-smoke
node --run debug-run -- autoresearch-demo
```

Run it manually:

```bash
node --run build
node packages/cli/dist/bin.js run dist/examples/autoresearcher.workflow.js \
  --runs-root .agent-runtime/autoresearch-runs \
  --run-id autoresearch-demo \
  --arg "topic=Open Agent Workflow orchestration" \
  --arg "iterations=2" \
  --arg "population=2" \
  --adapter mock
```

For a heavier real-world proof, run:

```bash
node --run complex-smoke
```

`complex-smoke` seeds fresh mock replay and real Codex baseline runs, builds the
workflow insights data, then launches real Codex workers in parallel to audit
the console app, docs, and runtime evidence. The command fails if the data cannot
prove both mock replay and non-mock Codex execution.

## Writing A Harness

A harness is a small workflow module. The runtime expects plain JavaScript after
build. The first statement must be literal `export const meta = ...`, followed by
one default run function:

```ts
export const meta = {
  name: "example",
  description: "A tiny workflow",
  phases: ["Plan", "Report"],
};

export default async function run(ctx) {
  await ctx.phase("Plan");
  const result = await ctx.agent("Do focused work", { label: "worker" });
  await ctx.phase("Report");
  const artifact = await ctx.artifact("result", { result });
  return { result, artifact };
}
```

Harnesses run in a deterministic VM for repeatable orchestration, not as an
untrusted-code security sandbox. Treat workflow scripts as trusted project code.
They should not import modules, read files directly, call shell commands, use
`Date.now()`, `new Date()`, or `Math.random()`. `meta.phases` is only upfront
documentation; the console's actual phase history comes from `ctx.phase(...)`
calls while the workflow runs. The harness is the coordinator; worker agents and
future adapters do the tool work. Truly untrusted workflows need process,
container, or remote isolation around the runtime.

## Current Runtime Primitives

- `agent(prompt, options)`: runs one worker through the configured adapter.
- `parallel(tasks, options)`: runs async task thunks with a concurrency cap.
- `pipeline(items, ...stages)`: fans items through sequential parallel stages.
- `phase(name)`: records a visible workflow phase.
- `log(message)`: records a workflow log event.
- `artifact(name, value)`: writes an artifact file and returns its path.
- `workflow(path, args)`: runs another harness with merged arguments.

## Adapter Shape

Adapters implement a small async event-stream contract. The included
`MockAdapter` is deterministic and credential-free, which lets tests prove the
runtime without calling Claude, Codex, Cursor, or Pi. `CodexExecAdapter` maps
Codex JSONL events into runtime events, captures raw adapter events, and returns
the final agent message through the same `agent()` primitive. `ClaudeCodeAdapter`
does the same for Claude Code's non-interactive `claude -p --output-format json`
mode and is available through `--adapter claude`. `OllamaAdapter` calls a local
Ollama server directly through HTTP and is available through
`--adapter ollama --model <name>`.

## License

MIT
