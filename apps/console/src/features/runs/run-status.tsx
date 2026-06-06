import type { WorkflowRunInsight } from "@zvadaadam/agent-workflow-core";
import { CircleAlert, CircleCheck, CircleHelp, CircleX, LoaderCircle, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";

interface StatusView {
  label: string;
  Icon: LucideIcon;
  className: string;
  iconClassName?: string;
}

export function RunStatusBadge({ run }: { run: WorkflowRunInsight }) {
  const status = getStatusView(run);
  const Icon = status.Icon;

  return (
    <span
      aria-label={status.label}
      className={cn(
        "inline-flex size-6 items-center justify-center rounded-full ring-1",
        status.className,
      )}
      role="img"
      title={status.label}
    >
      <Icon aria-hidden="true" className={status.iconClassName} size={15} />
    </span>
  );
}

function getStatusView(run: WorkflowRunInsight): StatusView {
  if (run.status === "failed" || run.product.status === "failed") {
    return {
      label: "Failed",
      Icon: CircleX,
      className: "bg-status-danger-surface text-status-danger ring-status-danger-border",
    };
  }

  if (run.status === "running" || run.product.status === "running") {
    return {
      label: "Running",
      Icon: LoaderCircle,
      className: "bg-status-info-surface text-status-info ring-status-info-border",
      iconClassName: "animate-spin",
    };
  }

  if (run.product.status === "succeeded") {
    return {
      label: "Succeeded",
      Icon: CircleCheck,
      className: "bg-status-good-surface text-status-good ring-status-good-border",
    };
  }

  if (run.product.status === "inconclusive") {
    return {
      label: "Inconclusive",
      Icon: CircleAlert,
      className: "bg-status-warn-surface text-status-warn ring-status-warn-border",
    };
  }

  return {
    label: run.product.status,
    Icon: CircleHelp,
    className: "bg-muted text-muted-foreground ring-border",
  };
}
