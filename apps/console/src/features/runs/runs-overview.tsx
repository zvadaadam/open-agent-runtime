import { useMemo } from "react";
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { WorkflowInsightsReport, WorkflowRunInsight } from "@zvadaadam/agent-workflow-core";

import { ConsolePage, ConsolePageBody, ConsolePageHeader } from "@/components/shell/console-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RunStatusBadge } from "@/features/runs/run-status";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";

const columnHelper = createColumnHelper<WorkflowRunInsight>();

export function RunsOverview({ report }: { report: WorkflowInsightsReport }) {
  const runs = useMemo(() => orderRunsForTable(report.runs), [report.runs]);
  const activeRuns = runs.filter((run) => run.status === "running");
  const columns = useMemo(() => [
    columnHelper.accessor("runId", {
      header: "Run",
      cell: (info) => {
        const run = info.row.original;
        return (
          <div className="min-w-0">
            <Link
              to="/runs/$runId"
              params={{ runId: run.runId }}
              className="block truncate font-medium text-foreground hover:text-primary"
            >
              {run.runId}
            </Link>
            <p className="truncate text-xs text-muted-foreground">{run.harness}</p>
          </div>
        );
      },
    }),
    columnHelper.accessor("product.status", {
      header: "Status",
      cell: (info) => <RunStatusBadge run={info.row.original} />,
    }),
    columnHelper.accessor("adapter", {
      header: "Adapter",
      cell: (info) => <Badge tone="neutral">{info.getValue()}</Badge>,
    }),
    columnHelper.accessor("durationMs", {
      header: "Duration",
      cell: (info) => formatDuration(info.getValue()),
    }),
    columnHelper.accessor("totalTokens", {
      header: "Tokens",
      cell: (info) => formatNumber(info.getValue()),
    }),
    columnHelper.accessor("artifacts", {
      header: "Artifacts",
      cell: (info) => formatNumber(info.getValue()),
    }),
    columnHelper.accessor("startedAt", {
      header: "Started",
      cell: (info) => formatDateTime(info.getValue()),
    }),
    columnHelper.display({
      id: "open",
      cell: (info) => (
        <Button variant="ghost" size="icon" aria-label={`Open ${info.row.original.runId}`} asChild>
          <Link to="/runs/$runId" params={{ runId: info.row.original.runId }}>
            <ArrowRight size={16} />
          </Link>
        </Button>
      ),
    }),
  ], []);

  const table = useReactTable({
    data: runs,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <ConsolePage className="max-w-[1480px]">
      <ConsolePageHeader>
        <h1 className="text-2xl font-semibold tracking-normal">Workflow runs</h1>
      </ConsolePageHeader>

      <ConsolePageBody className="overflow-hidden">
        <div className="flex h-full min-h-0 flex-col overflow-hidden border-y border-border bg-card">
          {activeRuns.length > 0 ? (
            <div className="shrink-0 border-b border-border bg-status-info-surface/45 px-4 py-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="inline-flex items-center gap-2 font-medium text-status-info">
                  <LoaderCircle className="animate-spin" size={16} />
                  Active workflow
                </span>
                {activeRuns.map((run) => (
                  <Link
                    key={run.runId}
                    to="/runs/$runId"
                    params={{ runId: run.runId }}
                    className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-md border border-status-info-border bg-background px-2 py-1 text-xs hover:bg-accent"
                  >
                    <span className="truncate font-medium">{run.runId}</span>
                    <span className="shrink-0 text-muted-foreground">seq {run.maxSeq}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
          <Table wrapperClassName="min-h-0 flex-1" className="min-w-[920px]">
            <TableHeader className="sticky top-0 z-10 bg-muted/60 text-xs uppercase text-muted-foreground">
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id} className="hover:bg-transparent">
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id} className="h-11 px-4 font-medium">
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} className="hover:bg-muted/45">
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="px-4 py-3">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </ConsolePageBody>
    </ConsolePage>
  );
}

function orderRunsForTable(runs: WorkflowRunInsight[]): WorkflowRunInsight[] {
  return [...runs].sort((left, right) => {
    if (left.status === "running" && right.status !== "running") return -1;
    if (right.status === "running" && left.status !== "running") return 1;
    return Date.parse(right.startedAt) - Date.parse(left.startedAt);
  });
}
