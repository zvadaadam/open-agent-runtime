# Agent Instructions

These instructions apply to the whole repository.

This file should stay durable. Do not turn it into a second README. Put changing
commands, package lists, implementation checklists, and roadmap details in the
docs that already own them.

Use this file as the product and engineering compass for agents. If a detail is
mostly a snapshot of today's implementation, an experiment, a temporary run, or a
personal scratch note, keep it out of this file.

## What Belongs Here

Keep stable guidance here:

- the product direction
- the mental model for workflows, harnesses, workers, runs, and the console
- architecture invariants that should survive refactors
- safety claims agents must not overstate
- UX principles that define the product's taste
- working rules that prevent repeated mistakes

Use other files for volatile material:

- `README.md` for current commands and user-facing setup
- `docs/package-architecture.md` for package names and dependency graphs
- `docs/local-cloud-run-architecture.md` for local/cloud execution design
- `docs/production-codebase-roadmap.md` for concrete next implementation steps

Do not put one-off run IDs, local ports, abandoned names, raw research dumps,
temporary screenshots, current TODO lists, or speculative implementation details
in `AGENTS.md`.

## North Star

Open Agent Workflow is a portable workflow runtime for coding agents.

The product lets a user write or generate a workflow harness that coordinates
many agent calls, records the execution, and exposes a console for understanding
what happened.

The project is heavily inspired by Claude Code dynamic workflows:

- The workflow is code, not just a long chat plan.
- The harness coordinates phases, loops, fan-out, verification, and stop
  conditions.
- Worker agents perform focused tasks.
- The runtime records events, artifacts, cache/replay data, and summaries.
- The user sees a concise run console, not a dump of every intermediate token.

Treat Claude Code dynamic workflows as product inspiration and compatibility
pressure. Do not copy Claude Code internals or depend on them.

Other developer-tool products can be useful references for taste and operating
model: observability consoles, durable workflow systems, and high-craft coding
agent tools. Treat those as inspiration for product quality, not as source code
to imitate blindly.

## Product Direction

The product is local-first and cloud-ready.

Local-first means users should be able to install a CLI, run workflows in an
ordinary coding workspace, and inspect those runs in a local console.

Cloud-ready means the same workflow semantics and run model should eventually
work with durable hosted execution, remote sandboxes, and shared storage. Cloud
should extend local workflows, not replace them.

Future cloud execution may involve Linux, macOS, GPU, and other sandbox pools,
but those are roadmap capabilities. Do not imply they exist until implemented.

## Workflow Sharing Direction

Workflows should eventually be shareable like skills, recipes, or commands.

The packaging format is intentionally undecided. Preserve room for:

- project-local workflows
- personal workflow libraries
- reusable workflow templates
- workflow registries
- generated workflows saved from successful runs
- workflows that can replay locally or in cloud

Prefer simple `.workflow.ts` files with clear metadata, typed args, and portable
runtime primitives. Avoid coupling workflow authoring to one agent provider.

## Architecture Invariants

Keep the dependency direction one-way:

- contracts and data models stay at the bottom
- workflow authoring helpers stay simple
- runtime execution must not import UI code
- adapters must not leak provider-specific shapes into core contracts
- the run API is the boundary between storage/runtime and product UI
- the console should consume the run API instead of reading runtime files
  directly

Before changing package boundaries, read:

- `docs/package-architecture.md`
- `docs/local-cloud-run-architecture.md`
- `docs/production-codebase-roadmap.md`

Those docs are the source of truth for current package names, commands, and
near-term implementation priorities.

## Runtime Model

A workflow harness is trusted project code. The current local runtime shape is
not a security sandbox for hostile code.

Be precise:

- Say trusted workflow code.
- Do not claim secure isolation unless a real sandbox exists.
- Agent worker calls may have powerful local abilities depending on adapter.
- Cloud sandboxes are future execution infrastructure, not current local
  protection.

## Console UX Principles

The console should feel like a serious developer operations tool.

Prioritize:

- dense, scan-friendly run lists
- selected run case files
- trace timelines and agent spans
- artifact inspection
- diagnostics and warnings
- replay/cancel actions only when the backend truly supports them
- URL-addressable run details
- mobile layouts that wrap text cleanly

Avoid:

- fake controls
- decorative dashboards
- dumping all JSON at once
- hover-only essential information
- broad marketing-style hero sections
- nested cards

## Agent Working Rules

When working in this repo:

- Read the current docs before larger architecture changes.
- Prefer existing boundaries over new abstractions.
- Keep public APIs small and typed.
- Add runtime validation at file, process, and network boundaries.
- Preserve clean install and clean checkout behavior.
- Do not rely on ignored local `.agent-runtime` data in tests.
- Keep examples runnable with the mock adapter unless explicitly testing a real
  backend.
- Avoid broad refactors mixed into product work.
- Update docs when commands, package boundaries, or user-facing behavior change.

Use `README.md` for current install, run, and validation commands.
