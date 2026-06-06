import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/cn";

const badgeVariants = cva(
  "inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium leading-5",
  {
    variants: {
      tone: {
        neutral: "border-border bg-muted text-muted-foreground",
        good: "border-status-good-border bg-status-good-surface text-status-good",
        warn: "border-status-warn-border bg-status-warn-surface text-status-warn",
        bad: "border-status-danger-border bg-status-danger-surface text-status-danger",
        info: "border-status-info-border bg-status-info-surface text-status-info",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
