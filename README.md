# Open Agent Worfklow

Open Agent Worfklow is a portable workflow runtime for coding agents. This repo
proves the central loop without any external AI credentials: a harness runs in a
restricted JavaScript VM, calls runtime primitives, dispatches worker calls
through a deterministic mock adapter, writes events and artifacts, and replays
cached agent results on an unchanged rerun.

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

## Run The Sample Workflow

```bash
node --run build
node dist/src/cli.js run dist/examples/security-audit.workflow.js \
  --runs-root .agent-runtime/demo-runs \
  --run-id demo \
  --arg "topic=Open Agent Worfklow" \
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
node dist/src/cli.js run dist/examples/local-model-direct.workflow.js \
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

## Workflow Insights Website

Start a live localhost viewer while a workflow runs:

```bash
node --run build
node dist/src/cli.js run dist/examples/security-audit.workflow.js \
  --adapter mock \
  --run-id live-demo \
  --arg "topic=Open Agent Worfklow" \
  --ui
```

The CLI prints a run-specific URL such as:

```text
http://127.0.0.1:8766/workflow-insights.html?run=live-demo
```

The viewer polls the runtime API, so the run appears as soon as
`summary.json` is created and updates while new events arrive. Use
`--ui-exit-on-complete` for CI or scripted checks that should not keep the
server open after the run finishes.

Serve existing run history without starting a workflow:

```bash
node dist/src/cli.js serve --port 8766
```

Useful live endpoints:

```text
/api/insights
/api/runs/<runId>
/api/runs/<runId>/events?after=<seq>
```

Generate a static HTML dashboard from local run artifacts:

```bash
node --run insights-site
```

This writes:

```text
site/workflow-insights.html
site/workflow-insights-data.json
```

The dashboard summarizes run counts, adapter mix, cache behavior, raw adapter
events, artifacts, token usage, and recommendations. It also includes a Runtime
Doctor panel for the selected run, which explains repeated invocations, cache
replay, missing artifacts, missing raw adapter events, and unresolved agent
lanes. It is intentionally static so it can be opened directly in a browser or
archived with a run.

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
node --run insights-site
node --run debug-run -- autoresearch-demo
```

Run it manually:

```bash
node --run build
node dist/src/cli.js run dist/examples/autoresearcher.workflow.js \
  --runs-root .agent-runtime/autoresearch-runs \
  --run-id autoresearch-demo \
  --arg "topic=Open Agent Worfklow orchestration" \
  --arg "iterations=2" \
  --arg "population=2" \
  --adapter mock
```

For a heavier real-world proof, run:

```bash
node --run complex-smoke
```

`complex-smoke` seeds fresh mock replay and real Codex baseline runs, builds the
workflow insights website, then launches real Codex workers in parallel to audit
the generated dashboard, docs, and runtime evidence. The command fails if the
website cannot prove both mock replay and non-mock Codex execution.

## Writing A Harness

A harness is a small workflow module:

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

Harnesses run in a restricted VM. They should not import modules, read files
directly, call shell commands, use `Date`, or use `Math.random`. The harness is
the coordinator; worker agents and future adapters do the tool work.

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
