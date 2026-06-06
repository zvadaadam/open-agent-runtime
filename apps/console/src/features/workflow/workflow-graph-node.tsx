import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Boxes, CircleX, Clock, Database, FileText, GitBranch, PackageCheck, Play } from "lucide-react";

import { cn } from "@/lib/cn";

import type { WorkflowFlowNode, WorkflowNodeKind, WorkflowNodeStatus } from "./workflow-graph-model";

export const workflowNodeTypes = {
  workflow: memo(function WorkflowGraphNode({ data, selected }: NodeProps<WorkflowFlowNode>) {
    const tone = nodeTone(data.kind, data.status);
    const Icon = tone.icon;

    return (
      <article
        className={cn(
          "w-[220px] cursor-grab rounded-md border bg-card text-card-foreground shadow-sm outline-none transition-[border-color,box-shadow] active:cursor-grabbing",
          "hover:border-ring/45 hover:shadow-md",
          tone.border,
          selected ? "border-ring shadow-md ring-2 ring-ring/25 ring-offset-2 ring-offset-background" : "",
        )}
      >
        <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-transparent" />
        <div className={cn("h-1 rounded-t-md", tone.strip)} />
        <div className="grid gap-2 p-3">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md", tone.iconBg, tone.iconText)}>
                <Icon size={14} />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-normal text-muted-foreground">{data.eyebrow}</p>
                <h3 className="mt-0.5 line-clamp-2 break-words text-sm font-semibold leading-5 [overflow-wrap:anywhere]">
                  {data.label}
                </h3>
              </div>
            </div>
            <span className={cn("mt-1 size-2 shrink-0 rounded-full", tone.dot)} aria-label={data.status} />
          </div>
          <p className="line-clamp-2 break-words text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{data.detail}</p>
          {data.metrics.length > 0 ? (
            <dl className="grid grid-cols-2 gap-1.5">
              {data.metrics.slice(0, 4).map((metric) => (
                <div key={`${metric.label}-${metric.value}`} className="min-w-0 rounded border border-border bg-muted/30 px-2 py-1">
                  <dt className="truncate text-[10px] uppercase tracking-normal text-muted-foreground">{metric.label}</dt>
                  <dd className="truncate text-xs font-semibold">{metric.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
        <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-transparent" />
      </article>
    );
  }),
};

function nodeTone(kind: WorkflowNodeKind, status: WorkflowNodeStatus) {
  if (status === "failed") {
    return {
      icon: CircleX,
      border: "border-status-danger-border",
      strip: "bg-status-danger",
      iconBg: "bg-status-danger-surface",
      iconText: "text-status-danger",
      dot: "bg-status-danger",
    };
  }

  if (status === "running") {
    return {
      icon: Clock,
      border: "border-status-info-border",
      strip: "bg-status-info",
      iconBg: "bg-status-info-surface",
      iconText: "text-status-info",
      dot: "bg-status-info",
    };
  }

  if (kind === "start") {
    return {
      icon: Play,
      border: "border-border",
      strip: "bg-muted-foreground",
      iconBg: "bg-muted",
      iconText: "text-muted-foreground",
      dot: "bg-muted-foreground",
    };
  }

  if (kind === "phase") {
    return {
      icon: GitBranch,
      border: "border-status-warn-border",
      strip: "bg-status-warn",
      iconBg: "bg-status-warn-surface",
      iconText: "text-status-warn",
      dot: "bg-status-warn",
    };
  }

  if (kind === "cache") {
    return {
      icon: Database,
      border: "border-status-tool-border",
      strip: "bg-status-tool",
      iconBg: "bg-status-tool-surface",
      iconText: "text-status-tool",
      dot: "bg-status-tool",
    };
  }

  if (kind === "agent") {
    return {
      icon: Boxes,
      border: "border-status-info-border",
      strip: "bg-status-info",
      iconBg: "bg-status-info-surface",
      iconText: "text-status-info",
      dot: "bg-status-info",
    };
  }

  if (kind === "artifact") {
    return {
      icon: FileText,
      border: "border-status-good-border",
      strip: "bg-status-good",
      iconBg: "bg-status-good-surface",
      iconText: "text-status-good",
      dot: "bg-status-good",
    };
  }

  return {
    icon: PackageCheck,
    border: "border-status-good-border",
    strip: "bg-status-good",
    iconBg: "bg-status-good-surface",
    iconText: "text-status-good",
    dot: "bg-status-good",
  };
}
