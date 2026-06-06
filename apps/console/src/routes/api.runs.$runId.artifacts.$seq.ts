import { createFileRoute } from "@tanstack/react-router";

import { badRequest, createConsoleRunApi, jsonResponse, notFound } from "@/lib/run-api.server";

export const Route = createFileRoute("/api/runs/$runId/artifacts/$seq")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const seq = Number.parseInt(params.seq, 10);
        if (!Number.isFinite(seq)) {
          return badRequest("Artifact seq must be a number");
        }

        const artifact = await createConsoleRunApi().getRunArtifact(params.runId, seq);
        return artifact ? jsonResponse(artifact) : notFound(`Artifact not found for run: ${params.runId}`);
      },
    },
  },
});
