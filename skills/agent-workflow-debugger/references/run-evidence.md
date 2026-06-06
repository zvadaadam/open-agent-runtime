# Workflow Run Evidence

Use this reference when debugging an Open Agent Workflow run.

## Local Run Directory

Default local runs live under:

```text
.agent-runtime/runs/<runId>/
├── events.jsonl
├── journal.jsonl
├── artifacts/
└── summary.json
```

Some commands use a custom `--runs-root`; inspect CLI output or `summary.json` before assuming the default.

## Event File

`events.jsonl` is append-only and ordered by `seq`.

Important event types:

- `workflow_started`: run ID and literal harness metadata.
- `phase`: actual visible phase history from `ctx.phase(...)`.
- `task_started`: worker label, task ID, prompt hash, step key.
- `adapter_raw_event` / `adapter_raw_text`: provider-specific evidence.
- `tool_call_started` / `tool_call_completed`: worker tool use.
- `task_completed`: final text, structured output, usage.
- `task_failed`: worker error.
- `task_cached`: replayed worker result from cache.
- `artifact`: durable emitted artifact.
- `workflow_completed`: final result and cache hit/miss counts.

Quick inspection:

```bash
node --run debug-run -- <runId>
node --run debug-run -- --json <runId>
```

Manual inspection:

```bash
tail -n 40 .agent-runtime/runs/<runId>/events.jsonl
cat .agent-runtime/runs/<runId>/summary.json
find .agent-runtime/runs/<runId>/artifacts -maxdepth 1 -type f -print
```

## Journal And Cache

`journal.jsonl` records cacheable agent calls. Unexpected cache hits usually come from stable `stepKey` plus unchanged prompt hash.

Debug checklist:

- Are agent labels stable?
- Did prompt text accidentally stay identical after inputs changed?
- Did the same run ID get reused?
- Did a rerun intentionally use the same runs root?

## Console Projection

The console should read the run API, not runtime files directly.

If raw evidence is correct but UI is wrong, inspect:

- `packages/server/src/event-projection.ts`
- `packages/server/src/insights.ts`
- `packages/server/src/product-view.ts`
- `apps/console/src/features/*`

If raw evidence is wrong, inspect runtime/adapters first:

- `packages/runtime/src/runtime.ts`
- `packages/runtime/src/harness.ts`
- `packages/adapters/src/*`

## Good Debug Output

Report:

```text
Observed:
- phase events: Plan, Review, Verify
- task_started: 3, task_completed: 2, task_failed: 1
- artifacts: 1

Root cause:
- verifier prompt was never awaited, so workflow completed before verification.

Fix:
- await ctx.agent(...) and include verifier output in final artifact.

Verified:
- node --run validate
- browser showed verifier lane and final artifact
```
