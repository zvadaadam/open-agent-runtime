import { createFileRoute } from "@tanstack/react-router";

import { createConsoleRunApi, jsonResponse, notFound } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/runs/$runId/events")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const url = new URL(request.url);
        const after = Number.parseInt(url.searchParams.get("after") ?? "0", 10);
        const result = await createConsoleRunApi().getRunEvents(params.runId, {
          afterSeq: Number.isFinite(after) ? after : 0,
        });
        return result ? jsonResponse(result) : notFound(`Run not found: ${params.runId}`);
      },
    },
  },
});
