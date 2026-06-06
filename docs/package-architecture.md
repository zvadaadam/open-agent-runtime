# Package Architecture

Open Agent Workflow is organized as a small product monorepo. The root package
is private. The workspace packages are publishable under `@zvadaadam/*`, and
the user-facing npm package and binary live in `packages/cli`.

## Packages

- `packages/core` owns pure contracts: workflow events, run state, run API
  metadata, insight reports, diagnostics, and shared primitive types.
- `packages/sdk` owns workflow-authoring helpers such as `defineWorkflow` and
  author-facing context types.
- `packages/runtime` owns execution: harness loading, workflow primitives,
  concurrency, journal/cache replay, and the local run store.
- `packages/adapters` owns worker backends: mock, Codex, Claude Code, Ollama,
  and future provider adapters.
- `packages/server` owns the run API, diagnostics, local filesystem backend,
  and local server.
- `packages/cli` owns the public `@zvadaadam/agent-workflow` package and
  `agent-workflow` command.
- `apps/console` owns the TanStack Start product console.

## Dependency Direction

```text
core
sdk -> core
runtime -> core
adapters -> core
server -> core, runtime
cli -> core, sdk, runtime, adapters, server
apps/console -> core, server
```

The console app consumes run APIs and contracts. It must not import the harness
VM, runtime store internals, or adapter implementations. That keeps local files
and future cloud storage behind the same run model.
