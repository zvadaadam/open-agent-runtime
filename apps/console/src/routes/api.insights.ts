import { createFileRoute } from "@tanstack/react-router";

import { createConsoleRunApi, jsonResponse } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/insights")({
  server: {
    handlers: {
      GET: async () => jsonResponse(await createConsoleRunApi().getInsights()),
    },
  },
});
