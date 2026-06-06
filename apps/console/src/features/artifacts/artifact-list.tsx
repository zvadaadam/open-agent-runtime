import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, LoaderCircle } from "lucide-react";
import type { WorkflowArtifactRef, WorkflowRunInsight } from "@zvadaadam/agent-workflow-core";

import { Badge } from "@/components/ui/badge";
import { runQueries } from "@/features/runs/api";
import { formatDateTime } from "@/lib/format";

export function ArtifactList({ run }: { run: WorkflowRunInsight }) {
  const [selectedSeq, setSelectedSeq] = useState(run.artifactRefs[0]?.seq ?? null);
  const selectedArtifact = useMemo(
    () => run.artifactRefs.find((artifact) => artifact.seq === selectedSeq) ?? run.artifactRefs[0],
    [run.artifactRefs, selectedSeq],
  );
  const selectedQuerySeq = selectedArtifact?.seq ?? -1;
  const artifactContent = useQuery({
    ...runQueries.artifact(run.runId, selectedQuerySeq),
    enabled: selectedArtifact !== undefined,
  });

  if (run.artifactRefs.length === 0) {
    return (
      <div className="border-y border-dashed border-border p-6 text-sm text-muted-foreground">
        This run did not emit artifacts.
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-[420px] overflow-hidden border-y border-border bg-card xl:grid-cols-[minmax(240px,360px)_minmax(0,1fr)]">
      <div className="min-h-0 overflow-auto border-b border-border xl:border-b-0 xl:border-r">
        {run.artifactRefs.map((artifact) => (
          <ArtifactButton
            key={`${artifact.seq}-${artifact.path}`}
            artifact={artifact}
            selected={artifact.seq === selectedArtifact?.seq}
            onSelect={() => setSelectedSeq(artifact.seq)}
          />
        ))}
      </div>

      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">
        {selectedArtifact ? (
          <>
            <div className="border-b border-border p-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <FileText className="shrink-0 text-status-info" size={16} />
                <h3 className="min-w-0 truncate text-sm font-semibold">{selectedArtifact.name}</h3>
                <Badge tone="neutral">seq {selectedArtifact.seq}</Badge>
                {artifactContent.data?.truncated ? <Badge tone="info">truncated</Badge> : null}
              </div>
              <p className="mt-1 truncate text-xs text-muted-foreground">{selectedArtifact.path}</p>
            </div>
            <ArtifactPreview
              loading={artifactContent.isLoading}
              error={artifactContent.error}
              content={artifactContent.data?.content}
              sizeBytes={artifactContent.data?.sizeBytes}
            />
          </>
        ) : (
          <div className="p-6 text-sm text-muted-foreground">Select an artifact to inspect it.</div>
        )}
      </div>
    </div>
  );
}

function ArtifactButton({
  artifact,
  selected,
  onSelect,
}: {
  artifact: WorkflowArtifactRef;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={[
        "flex w-full min-w-0 gap-3 border-b border-border px-3 py-2.5 text-left transition-colors last:border-b-0",
        selected
          ? "bg-muted text-foreground"
          : "bg-card hover:bg-muted/50",
      ].join(" ")}
    >
      <FileText className="mt-0.5 shrink-0 text-status-info" size={18} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{artifact.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{artifact.path}</span>
        <span className="mt-1 block text-xs text-muted-foreground">seq {artifact.seq} · {formatDateTime(artifact.time)}</span>
      </span>
    </button>
  );
}

function ArtifactPreview({
  loading,
  error,
  content,
  sizeBytes,
}: {
  loading: boolean;
  error: Error | null;
  content: string | undefined;
  sizeBytes: number | undefined;
}) {
  if (loading) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="animate-spin" size={16} />
        Loading artifact
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 text-sm text-status-danger">
        Could not open artifact: {error.message}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 text-xs text-muted-foreground">
        <span>Preview</span>
        {sizeBytes !== undefined ? <span>{formatBytes(sizeBytes)}</span> : null}
      </div>
      <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words bg-muted/20 p-3 font-mono text-xs leading-5">
        {formatArtifactContent(content ?? "") || "Artifact is empty."}
      </pre>
    </div>
  );
}

function formatArtifactContent(content: string): string {
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / 104_857.6) / 10} MB`;
}
