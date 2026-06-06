import { createFileRoute } from "@tanstack/react-router";

import { createConsoleRunApi, jsonResponse, notFound } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/runs/$runId/operations")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const result = await createConsoleRunApi().getRunOperations(params.runId);
        return result ? jsonResponse(result) : notFound(`Run not found: ${params.runId}`);
      },
    },
  },
});
