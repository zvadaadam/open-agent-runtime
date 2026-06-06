import { createFileRoute } from "@tanstack/react-router";

import { createConsoleRunApi, jsonResponse } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/runtime")({
  server: {
    handlers: {
      GET: async () => jsonResponse(await createConsoleRunApi().getInfo()),
    },
  },
});
