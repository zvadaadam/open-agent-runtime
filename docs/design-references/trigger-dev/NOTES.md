# Trigger.dev Product Reference

These screenshots are copied from the local Trigger.dev checkout at:

`/Users/adamzvada/Documents/Codex/2026-06-03/trigger.dev/docs/images`

I could not run Trigger.dev locally in this environment because the checkout has no installed
dependencies, `pnpm` is not available, and Docker is not installed. The contributing guide also
requires Postgres, Redis, Electric, MinIO, ClickHouse, S2, migrations, seeds, and a built webapp
before the dashboard can run. The screenshots below are therefore the checked-in product references
from Trigger.dev's own docs.

## Captured Screens

- `01-run-detail.png` - canonical run trace: left nav, trace tree/timeline, right inspector.
- `02-run-in-progress.png` - live run state with reload indicator, filters, striped active bars.
- `03-run-log.png` - completed nested trace with parent/child runs and timing bars.
- `04-run-metadata.png` - right inspector tabs with JSON metadata.
- `05-runs-list.png` - dense run list with filters, table rows, row action menu.
- `06-bulk-actions.png` - table plus selected-object detail panel and bottom actions.
- `07-usage-dashboard.png` - usage page with simple metric statement, chart, then task table.
- `08-metrics-dashboard.png` - metrics cards and charts as secondary observability surface.
- `09-opentelemetry-trace.png` - deep trace view with nested spans and inspector payload/output.

## Product Patterns To Borrow

- Use a real app shell: persistent left navigation, compact 40px page header, and object-first pages.
- Prefer a single working surface over many cards. Trigger.dev's run page is mostly one split pane.
- Make the selected object obvious. Lists and trees feed a right inspector that changes with selection.
- Use density deliberately: 32px rows, small status badges, compact filters, muted borders.
- Keep run visualization operational: tree structure on the left, time bars on the right, inspector details.
- Put metrics in a secondary view. They help explain the run, but they should not dominate the run screen.
- Avoid decorative hero blocks. The product value is navigation, selection, filtering, replay/debug actions,
  and evidence.

## Source Components Inspected

- `apps/webapp/app/routes/_app.orgs.$organizationSlug.projects.$projectParam.env.$envParam.runs.$runParam/route.tsx`
- `apps/webapp/app/components/run/RunTimeline.tsx`
- `apps/webapp/app/components/runs/v3/TaskRunsTable.tsx`
- `apps/webapp/app/components/primitives/Table.tsx`
- `apps/webapp/app/components/primitives/PageHeader.tsx`
- `apps/webapp/app/components/primitives/ClientTabs.tsx`
- `apps/webapp/app/components/layout/AppLayout.tsx`
- `apps/webapp/app/components/navigation/SideMenu.tsx`
- `apps/webapp/app/components/navigation/SideMenuItem.tsx`
- `apps/webapp/tailwind.config.js`
