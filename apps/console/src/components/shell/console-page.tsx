import type { HTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export function ConsolePage({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mx-auto flex h-svh min-h-0 w-full flex-col px-4 pt-4 md:px-6 md:pt-6", className)}
      {...props}
    />
  );
}

export function ConsolePageHeader({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <header
      className={cn("shrink-0 border-b border-border pb-4", className)}
      {...props}
    />
  );
}

export function ConsolePageBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("min-h-0 flex-1 overflow-auto py-4", className)}
      {...props}
    />
  );
}
