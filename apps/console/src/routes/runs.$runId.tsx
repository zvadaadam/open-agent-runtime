import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/shell/app-shell";
import { ConsolePage, ConsolePageBody } from "@/components/shell/console-page";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { runQueries } from "@/features/runs/api";
import { RunDetail } from "@/features/runs/run-detail";

export const Route = createFileRoute("/runs/$runId")({
  component: RunDetailRoute,
});

function RunDetailRoute() {
  const { runId } = Route.useParams();
  const insights = useQuery(runQueries.insights);
  const run = useQuery(runQueries.run(runId));
  const events = useQuery(runQueries.events(runId, run.data?.status === "running"));

  return (
    <AppShell report={insights.data} selectedRunId={runId}>
      {run.data ? (
        <RunDetail run={run.data} events={events.data} />
      ) : (
        <LoadingState runId={runId} error={run.error} />
      )}
    </AppShell>
  );
}

function LoadingState({ runId, error }: { runId: string; error: Error | null }) {
  return (
    <ConsolePage className="max-w-[1640px]">
      <ConsolePageBody>
        <Card className="rounded-md shadow-none">
          <CardContent className="p-6 text-sm">
            <p className="font-medium">{error ? `Could not load ${runId}.` : `Loading ${runId}...`}</p>
            {error ? <p className="mt-2 text-muted-foreground">{error.message}</p> : null}
            {!error ? (
              <div className="mt-5 grid gap-3">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-28 w-full" />
                <Skeleton className="h-72 w-full" />
              </div>
            ) : null}
          </CardContent>
        </Card>
      </ConsolePageBody>
    </ConsolePage>
  );
}
