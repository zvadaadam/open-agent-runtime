# Console Frontend Review Matrix

This matrix tracks the frontend review for the TanStack Start console in
`apps/console`. It is intentionally about component ownership and UX direction,
not a full implementation checklist.

## Passes

| Pass | Focus | Status | Notes |
| --- | --- | --- | --- |
| 1 | App shell, sidebar, navigation hierarchy | Complete | Replaced the custom shell with shadcn `Sidebar`/`SidebarInset`, a concise brand block, and recent-run navigation. |
| 2 | Product surfaces and repeated primitives | Complete | Reused shadcn `Card`, `Input`, `Table`, `Skeleton`, `Button`, and existing tabs/badges across run overview, run detail, trace, artifacts, events, and route states. |
| 3 | Design-engineering polish and verification | Complete | Added reduced-motion handling, touch target support, disabled cursor behavior, targeted transitions, and build/browser verification. |
| 4 | Trigger.dev-inspired trace comprehension | Complete | Reworked the Trace tab into a lifecycle rail, relative agent span timeline, selected-span meter, and span event evidence panel. |
| 5 | Workflow graph and source inspection | Complete | Added a high-level workflow graph plus source-code inspector so a run can be understood before opening event-level trace data. |

## Reviewed Files

| File | Role | Component direction | Review notes |
| --- | --- | --- | --- |
| `apps/console/src/components/shell/app-shell.tsx` | Global product shell | shadcn `Sidebar`, `SidebarProvider`, `SidebarInset`, `SidebarMenu`, `Badge` | Owns persistent navigation, concise brand context, backend/storage status, and recent runs. Keep fake routes out until implemented. |
| `apps/console/src/components/ui/badge.tsx` | Local status primitive | Existing CVA badge | Keep small and semantic for run status, adapter, cache, and diagnostic labels. |
| `apps/console/src/components/ui/button.tsx` | shadcn action primitive | shadcn `Button` with `asChild` | Use `asChild` for links to avoid nested interactive elements. |
| `apps/console/src/components/ui/card.tsx` | shadcn surface primitive | shadcn `Card` family | Use for repeated metrics, framed tools, route states, and inspector panes. Prefer `rounded-md` overrides in product screens. |
| `apps/console/src/components/ui/dropdown-menu.tsx` | shadcn menu primitive | Radix dropdown wrapper | Generated component patched for `exactOptionalPropertyTypes`. Not used heavily yet, but ready for future run actions. |
| `apps/console/src/components/ui/input.tsx` | shadcn form primitive | shadcn `Input` | Used for run search. Keeps mobile font size at 16px through shadcn default. |
| `apps/console/src/components/ui/separator.tsx` | shadcn divider primitive | shadcn `Separator` | Available for product sections that need explicit grouping. |
| `apps/console/src/components/ui/sheet.tsx` | shadcn mobile overlay primitive | Radix dialog wrapper | Used by shadcn sidebar for mobile navigation. |
| `apps/console/src/components/ui/sidebar.tsx` | shadcn app layout primitive | shadcn `Sidebar` family | Fixed hook import path and replaced broad rail transition with targeted transition. |
| `apps/console/src/components/ui/skeleton.tsx` | shadcn loading primitive | shadcn `Skeleton` | Used in shell recent-runs loading and route loading states. |
| `apps/console/src/components/ui/table.tsx` | shadcn table primitive | shadcn `Table` family | Used with TanStack Table as the data engine for runs overview. |
| `apps/console/src/components/ui/tabs.tsx` | Existing Base UI tabs | Base UI tabs with targeted indicator transition | Keep; already compact and keyboard-capable. Avoid `transition-all`. |
| `apps/console/src/components/ui/tooltip.tsx` | shadcn tooltip primitive | Radix tooltip wrapper | Used indirectly by the shadcn sidebar for collapsed labels. |
| `apps/console/src/features/artifacts/artifact-list.tsx` | Artifact inspector | shadcn `Card`/`CardContent`, TanStack Query | Opens artifacts through the run API in a list-plus-preview layout. |
| `apps/console/src/features/runs/api.ts` | Client API query definitions | TanStack Query contracts | Keep UI-free. Owns fetch/query boundaries only. |
| `apps/console/src/features/runs/run-detail.tsx` | Selected run product surface | shadcn `Card`, existing `Tabs`, `Badge` | Owns compact run facts, trace, artifact inspector, event log, next action, and decision loop. |
| `apps/console/src/features/runs/run-status.tsx` | Run status label | Existing `Badge` | Keep centralized so status vocabulary stays consistent. |
| `apps/console/src/features/runs/runs-overview.tsx` | Run list product surface | shadcn `Input`, `Table`, `Card`, `Button` | TanStack Table remains the state/data engine; shadcn owns the rendered control layer. |
| `apps/console/src/features/trace/trace-timeline.tsx` | Agent span timeline | shadcn `Card`, `Badge`, `Separator` | Inspired by Trigger.dev's run/span visualization: lifecycle rail, relative agent bars, marker dots, selected span meter, and event evidence. |
| `apps/console/src/features/workflow/workflow-view.tsx` | Workflow graph and source inspector | SVG graph, shadcn `Card`, TanStack Query | Shows start, phases, agent lane groups, artifacts, final state, and the workflow code loaded through the run API. |
| `apps/console/src/hooks/use-mobile.tsx` | shadcn responsive hook | shadcn sidebar dependency | Keep colocated under `hooks`; sidebar imports it from `@/hooks/use-mobile`. |
| `apps/console/src/lib/cn.ts` | Class merge helper | `clsx` + `tailwind-merge` | Required by shadcn primitives. |
| `apps/console/src/lib/format.ts` | Display formatting | Framework-free helpers | Keep UI-free and reusable by shell/features. |
| `apps/console/src/lib/run-api.server.ts` | Server-side API bridge | Server-only data access | Keep out of client components. This is the local/cloud API boundary. |
| `apps/console/src/router.tsx` | TanStack router creation | TanStack Start router | No shadcn needed. |
| `apps/console/src/routes/__root.tsx` | HTML shell and not-found route | shadcn `Card`, `Button`, Sonner | Owns document, query provider, global CSS link, and polished not-found state. |
| `apps/console/src/routes/api.insights.ts` | API route | Server-only route | No UI components. Keep as API contract surface. |
| `apps/console/src/routes/api.runs.$runId.events.ts` | API route | Server-only route | No UI components. Keep as API contract surface. |
| `apps/console/src/routes/api.runs.$runId.artifacts.$seq.ts` | API route | Server-only route | Serves artifact preview content for the console inspector. |
| `apps/console/src/routes/api.runs.$runId.source.ts` | API route | Server-only route | Serves workflow source content for the graph/source inspector. |
| `apps/console/src/routes/api.runs.$runId.operations.ts` | API route | Server-only route | No UI components. Keep as API contract surface. |
| `apps/console/src/routes/api.runs.$runId.ts` | API route | Server-only route | No UI components. Keep as API contract surface. |
| `apps/console/src/routes/api.runtime.ts` | API route | Server-only route | No UI components. Keep as API contract surface. |
| `apps/console/src/routes/index.tsx` | Redirect route | TanStack Router | No UI needed; route should stay minimal. |
| `apps/console/src/routes/runs.$runId.tsx` | Run detail route | shadcn `Card`, `Skeleton`, `AppShell` | Keeps shell visible during loading/error states. |
| `apps/console/src/routes/runs.index.tsx` | Runs index route | shadcn `Card`, `Skeleton`, `AppShell` | Keeps shell visible during loading/error states. |
| `apps/console/src/styles/globals.css` | Theme and global polish | shadcn CSS variables + product globals | Includes sidebar vars, reduced-motion handling, touch target support, and disabled cursor behavior. |
| `apps/console/src/vite-env.d.ts` | Vite types | Generated/types-only | No UI changes. |
| `apps/console/src/routeTree.gen.ts` | Generated route tree | Generated by TanStack Router | Do not edit manually. |
