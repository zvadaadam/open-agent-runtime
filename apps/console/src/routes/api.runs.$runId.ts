import { createFileRoute } from "@tanstack/react-router";

import { createConsoleRunApi, jsonResponse, notFound } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/runs/$runId")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const run = await createConsoleRunApi().getRun(params.runId);
        return run ? jsonResponse(run) : notFound(`Run not found: ${params.runId}`);
      },
    },
  },
});
