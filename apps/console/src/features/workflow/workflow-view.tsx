import { useQuery } from "@tanstack/react-query";
import { Code2, LoaderCircle } from "lucide-react";
import type { WorkflowRunInsight, WorkflowRunSourceResult } from "@zvadaadam/agent-workflow-core";

import { Badge } from "@/components/ui/badge";
import { runQueries } from "@/features/runs/api";
import { WorkflowGraph } from "@/features/workflow/workflow-graph";

export function WorkflowView({ run }: { run: WorkflowRunInsight }) {
  const source = useQuery(runQueries.source(run.runId));

  return (
    <div className="grid min-h-full grid-rows-[minmax(520px,1fr)_auto] gap-3">
      <WorkflowGraph run={run} />
      <SourcePanel
        loading={source.isLoading}
        error={source.error}
        source={source.data}
      />
    </div>
  );
}

function SourcePanel({
  loading,
  error,
  source,
}: {
  loading: boolean;
  error: Error | null;
  source: WorkflowRunSourceResult | undefined;
}) {
  if (loading) {
    return (
      <div className="flex h-32 items-center justify-center gap-2 border-y border-border text-sm text-muted-foreground">
        <LoaderCircle className="animate-spin" size={16} />
        Loading workflow source
      </div>
    );
  }

  if (error || !source || !source.available) {
    return (
      <div className="border-y border-dashed border-border p-4 text-sm text-muted-foreground">
        {error ? `Could not load workflow source: ${error.message}` : source?.message ?? "Workflow source is not available for this run."}
      </div>
    );
  }

  return (
    <div className="overflow-hidden border-y border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase text-muted-foreground">Workflow source</p>
          <h2 className="mt-1 flex min-w-0 items-center gap-2 text-sm font-semibold">
            <Code2 className="shrink-0 text-status-info" size={16} />
            <span className="truncate">{source.sourcePath}</span>
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone="neutral">{source.language}</Badge>
          <Badge tone={source.resolvedBy === "summary" ? "good" : "info"}>{source.resolvedBy}</Badge>
        </div>
      </div>
      <CodeBlock content={source.content} />
    </div>
  );
}

function CodeBlock({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="max-h-[560px] overflow-auto bg-muted/20 font-mono text-xs leading-5">
      <ol className="min-w-max py-3">
        {lines.map((line, index) => (
          <li key={index} className="grid grid-cols-[54px_minmax(0,1fr)] gap-3 px-3">
            <span className="select-none text-right text-muted-foreground">{index + 1}</span>
            <code className="whitespace-pre">{line || " "}</code>
          </li>
        ))}
      </ol>
    </div>
  );
}
