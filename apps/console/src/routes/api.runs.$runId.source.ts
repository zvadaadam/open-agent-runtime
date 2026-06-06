import { createFileRoute } from "@tanstack/react-router";

import { createConsoleRunApi, jsonResponse, notFound } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/runs/$runId/source")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const source = await createConsoleRunApi().getRunSource(params.runId);
        return source ? jsonResponse(source) : notFound(`Run not found: ${params.runId}`);
      },
    },
  },
});
