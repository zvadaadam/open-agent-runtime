# Braintrust Monitoring Reference

This screenshot was provided by the user as a strong visual reference for the monitoring and
workflow debugging product direction.

Original local screenshot path:

`/var/folders/w4/4825bw6x43353pm_kt61z2j00000gn/T/TemporaryItems/NSIRD_screencaptureui_s1rSO3/Screenshot 2026-06-05 at 11.10.32.png`

## Captured Screen

- `01-logs-monitoring-layout.png` - Braintrust-style logs monitoring app with a dense table,
  activity histogram, trace tree, and right-side root-span inspector.

## Layout Map

```text
Project nav | logs workbench: banner, toolbar, histogram, traces table | trace tree | root-span inspector
```

## Product Patterns To Borrow

- Treat the trace/log table as the main working object. The screen should feel like a real console,
  not a dashboard made of unrelated cards.
- Keep a persistent left project nav with clear product areas: Overview, Logs, Monitor, Topics,
  Review, Experiments, Datasets, Prompts, Tools, Settings.
- Put operational state above the work surface: plan/limit warning, saved view selector, filters,
  display options, search, date range, and refresh.
- Use a compact activity histogram immediately above the table so the user can see bursts, gaps,
  and failures before selecting a row.
- Let table rows carry classification chips, task labels, sentiment/status, issue state, and short
  input/output previews without expanding every detail inline.
- Use the right side as a linked inspection area: selected row feeds a trace tree, and selected span
  feeds the inspector.
- Split detail inspection into sections such as Metrics, Classifications, Input, Output, and
  Metadata. Keep these collapsible and scannable.
- Make the selected trace obvious across all panes: table row, trace tree node, and root-span detail
  should all reinforce the same object.
- Prefer calm light-mode density for monitoring. This reference is more product-console than
  cinematic visualization.

## Implications For Open Agent Workflow

- Add a Logs or Traces mode in addition to the current run-detail view.
- For many workflow runs, start with a table plus histogram. For one selected run, show the trace
  tree and inspector.
- Keep visualizations purposeful: timeline, span tree, token/cost metrics, prompt/output previews,
  classifications, errors, retries, and agent decisions.
- Make local and future cloud runs look the same in the console by rendering from the same run API
  shape.
- Avoid showing every raw datum at once. The product should help the user decide what to inspect
  next.
