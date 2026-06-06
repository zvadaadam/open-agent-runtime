import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/shell/app-shell";
import { ConsolePage, ConsolePageBody } from "@/components/shell/console-page";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { runQueries } from "@/features/runs/api";
import { RunsOverview } from "@/features/runs/runs-overview";

export const Route = createFileRoute("/runs/")({
  component: RunsIndexRoute,
});

function RunsIndexRoute() {
  const insights = useQuery(runQueries.insights);

  return (
    <AppShell report={insights.data}>
      {insights.data ? (
        <RunsOverview report={insights.data} />
      ) : (
        <LoadingState error={insights.error} />
      )}
    </AppShell>
  );
}

function LoadingState({ error }: { error: Error | null }) {
  return (
    <ConsolePage className="max-w-[1480px]">
      <ConsolePageBody>
        <Card className="rounded-md shadow-none">
          <CardContent className="p-6 text-sm">
            <p className="font-medium">{error ? "Could not load workflow runs." : "Loading workflow runs..."}</p>
            {error ? <p className="mt-2 text-muted-foreground">{error.message}</p> : null}
            {!error ? (
              <div className="mt-5 grid gap-3">
                <Skeleton className="h-10 w-full max-w-sm" />
                <Skeleton className="h-64 w-full" />
              </div>
            ) : null}
          </CardContent>
        </Card>
      </ConsolePageBody>
    </ConsolePage>
  );
}
