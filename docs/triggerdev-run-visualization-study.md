# Trigger.dev Run Visualization Study

Reference repo cloned for this study:
`/tmp/open-agent-workflow-reference-trigger.dev`

This is a design and architecture study, not a source-copy plan. The useful
lesson from Trigger.dev is the product model: a workflow run is easier to debug
when lifecycle, spans, events, and selected evidence are separate but adjacent.

## Files Reviewed

| Trigger.dev file | What it shows | Takeaway for Open Agent Workflow |
| --- | --- | --- |
| `apps/webapp/app/components/run/RunTimeline.tsx` | Vertical lifecycle and span timelines with distinct event markers and duration lines. | Model workflow lifecycle as event markers plus duration gaps, not only rows in a table. |
| `apps/webapp/app/components/runs/v3/SpanHorizontalTimeline.tsx` | Compact start-duration-finish strip for a selected span. | Selected agent spans need a compact temporal summary in the inspector. |
| `apps/webapp/app/components/runs/v3/SpanEvents.tsx` | Event list that filters internal events and gives errors special treatment. | Agent spans should show concrete event evidence, with errors/files/tools visually distinct. |
| `apps/webapp/app/components/primitives/Timeline.tsx` | Primitive timeline coordinate model: root duration, points, spans, and cursor-follow helpers. | Keep timeline math as small reusable helpers: root range, percent position, span width. |
| `apps/webapp/app/routes/storybook.run-and-span-timeline/route.tsx` | Storybook examples for lifecycle states, in-progress states, errors, and spans with pre-start events. | We should maintain visual fixtures or screenshots for trace states as the console evolves. |
| `apps/webapp/app/routes/...runs.$runParam.spans.$spanParam/route.tsx` | Production run/span split: detail panel loads a run or span, then renders overview, metadata, context, timeline, logs, and actions. | Our run detail should keep trace, artifacts, diagnostics, events, and case-file context close, but not collapse them into one JSON dump. |
| `apps/webapp/app/utils/timelineSpanEvents.ts` | Maps low-level span events into friendly timeline labels with admin-only filtering. | Runtime events need a presentation adapter that turns raw events into product labels. |

## Product Patterns Worth Adopting

| Pattern | Why it matters | Our implementation |
| --- | --- | --- |
| Lifecycle rail | Users first need to know where the run is in the process. | `WorkflowLifecycle` in `TraceTimeline` shows workflow start, phases, and completion/failure. |
| Relative span bars | Parallelism is invisible in a plain table. | Agent rows now render offset and width against the run's full time range. |
| Selected span inspector | Dense traces need focus without losing context. | Right-side inspector shows selected span status, compact meter, facts, final preview, and event evidence. |
| Event markers on spans | Tool calls, files, failures, and adapter events should appear where they happened. | Span rows render small markers for per-agent workflow event markers. |
| Friendly event evidence | Raw events are useful, but only after the user has a label and sequence anchor. | Selected span event list shows label, sequence, and compact detail. |
| Stable visual states | Trace UIs must work for success, failure, cached, and running spans. | Agent bars use status color roles and preserve text/tap targets. |

## What We Should Not Copy

- Trigger.dev's exact route model; it is built around hosted task runs, spans,
  ClickHouse, logs, and multi-tenant project routing.
- Their dark palette and brand-specific primitives.
- Admin-only event filtering until Open Agent Workflow has a real account and
  capability model.
- Full OpenTelemetry schema exposure in the console. Our current model should
  stay agent-workflow-native and add OTel compatibility later if useful.

## Follow-Up Direction

The next durable step is a small trace presentation adapter in `packages/core`
or `apps/console/src/features/trace`: raw `WorkflowEventMarker` and
`TimedWorkflowEvent` values should map into stable display labels, marker
tones, and evidence groups. That keeps visualization decisions out of runtime
storage and avoids teaching every component raw event unions.
