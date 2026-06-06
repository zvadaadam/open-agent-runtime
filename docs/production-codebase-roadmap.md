# Production Codebase Roadmap

Open Agent Workflow should grow like a serious developer tool: small public API,
strict internal boundaries, boring automation, and a run console that can move
from local files to hosted storage without changing workflow semantics.

This roadmap takes the useful lessons from opencode without copying its full
complexity too early.

## North Star

The product object is a workflow run.

Every layer should preserve the same mental model:

- A workflow script coordinates work.
- The runtime emits events, artifacts, summaries, and journal records.
- Adapters execute agent calls.
- The run API exposes persisted state.
- The run console operates on the run API.
- The CLI is the user's local entrypoint.

## Target Package Shape

Current shape has moved to console language:

```text
packages/core              contracts, event model, run API types, diagnostics
packages/sdk               workflow authoring helpers
packages/runtime           local harness execution, store, cache, replay
packages/adapters          codex, claude, ollama, mock, future providers
packages/server            local HTTP API and filesystem-backed run API
packages/cli               public agent-workflow package and binary
apps/console               TanStack Start product console
```

Keep `/workflow-insights.html` only as a compatibility redirect to `/runs`.

## Production Management

### Type Safety

Keep type checking as a first-class root command:

```bash
node --run typecheck
```

The package graph uses `tsc -b`; the console app uses a separate Vite/TanStack
typecheck. Do not add `tsgo` until typecheck time becomes painful. opencode uses
`tsgo`, but it has a larger package graph and a stronger need for speed.

### Linting

Add one fast lint command before publishing more code:

```text
lint -> oxlint or eslint
format -> prettier or biome
check -> typecheck + lint + test + smoke
```

opencode uses `oxlint`; that is a good fit here because it is fast and simple.
Do not add a large custom lint rule set yet.

### Workspace Orchestration

Stay with plain scripts until package count grows further. Add Turbo only when
build/test/typecheck runs are slow enough to need caching and task graphs.

If Turbo is added, keep the task graph boring:

```text
typecheck
build
test dependsOn ^build
smoke dependsOn build
pack dependsOn build
```

### Release Checks

Production release should always prove:

- clean install from packed tarballs
- `agent-workflow --help`
- sample workflow run
- cached replay
- console build
- local run API smoke
- clean-cwd test run

Make this a script such as `node --run release:check`.

## Runtime Data Contracts

Types alone are not enough once data crosses process, file, or cloud boundaries.
Add runtime validation for:

- `summary.json`
- `events.jsonl`
- `journal.jsonl`
- `/api/runtime`
- `/api/insights`
- `/api/runs/:id`

Use a small schema library first. Zod is the pragmatic default. Effect Schema is
worth considering only if the server/cloud runtime moves into Effect.

## Effect TS

Do not adopt Effect across the whole repo now.

Use it only if a subsystem needs the things Effect is excellent at:

- cancellation
- retries and schedules
- scoped resources
- typed service layers
- typed error channels
- streams
- cloud runtime orchestration

Best first candidates:

```text
packages/cloud-runtime     durable hosted execution
packages/server            streaming/event APIs
packages/adapters          retries, cancellation, rate limits
```

Avoid Effect in:

```text
packages/core
packages/sdk
workflow authoring API
apps/console UI components
```

The workflow author experience must stay simple JavaScript/TypeScript.

## Console Product Direction

The console should become an operational surface, not a passive report:

- runs list
- selected run case file
- trace tree
- phase and agent timeline
- artifacts
- diagnostics
- replay action
- cancel action for live runs
- compare runs
- export/share

The console app now owns routing, filters, trace views, artifacts, and
diagnostics. Next it should own live updates, compare runs, auth, and cloud
backend selection.

## Cloud Path

Local and cloud should share one run API contract.

Add cloud only behind this interface:

```text
WorkflowRunApi
```

The storage backend can change from `.agent-runtime` files to hosted database and
object storage, but the console should not care.

Likely future packages:

```text
packages/cloud-runtime     durable workflow execution
packages/storage           filesystem, sqlite, postgres/s3 adapters
packages/auth              cloud auth/session contracts
packages/telemetry         traces, metrics, event export
```

Do not add these before one real cloud use case needs them.

## Immediate Next Steps

1. Ship compiled console assets through the CLI package.
2. Add `lint`, `format`, and `check` scripts.
3. Add runtime schemas for persisted run files and API responses.
4. Add `release:check` that packs, installs, and smoke-tests the CLI.
5. Add visual regression smoke for `/runs` and `/runs/:id`.
6. Only then consider Turbo, Effect, hosted storage, and deployable cloud runtime.

## Rule Of Thumb

Production does not mean adding the biggest framework. Production means every
boundary is explicit, every command is reproducible, every artifact is validated,
and every public surface can survive a clean machine.
