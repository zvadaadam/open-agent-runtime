import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/shell/app-shell";
import { runQueries } from "@/features/runs/api";
import { CreateWorkflowPage } from "@/features/workflows/create-workflow-page";

export const Route = createFileRoute("/workflows/new")({
  component: CreateWorkflowRoute,
});

function CreateWorkflowRoute() {
  const insights = useQuery(runQueries.insights);

  return (
    <AppShell report={insights.data} activeSection="create">
      <CreateWorkflowPage />
    </AppShell>
  );
}
