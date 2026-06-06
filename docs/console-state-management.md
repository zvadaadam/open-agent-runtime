# Console State Management

The console uses Zustand for client UI state and TanStack Query for runtime
data. Keep that boundary strict.

## Zustand Owns

- Run list search text.
- Active run-detail tab per run.
- Selected trace span per run.

These values are local product state. They improve navigation continuity, but
they are not authoritative workflow data.

## TanStack Query Owns

- Runtime metadata.
- Run insights.
- Individual run detail.
- Run events.
- Run operations.

Do not copy query results into Zustand. Query already provides caching,
staleness, polling, and invalidation for server-backed state.

## URL State Owns

- Current route.
- Current run id.

Use route params when state should be shareable in a link. Promote filters or
trace selections into URL search params only when sharing those exact views
becomes a product requirement.

## Store Location

The app-wide console store lives at
`apps/console/src/stores/console-store.ts`.

Prefer small selector hooks exported from that module over selecting large
state objects inside components. This keeps renders scoped and makes the UI
state boundary easier to review.

Selector hooks should return stored values or stable store actions. Do not
create per-render closure actions inside a Zustand selector; React can treat
those snapshots as unstable and loop. Instead, select the value and the raw
action separately, then pass route/run ids at the call site.
