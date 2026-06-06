import { Tabs as BaseTabs } from "@base-ui/react/tabs";

import { cn } from "@/lib/cn";

export const Tabs = BaseTabs.Root;
export const TabsPanel = BaseTabs.Panel;

export function TabsList({ className, ...props }: BaseTabs.List.Props) {
  return (
    <BaseTabs.List
      className={cn(
        "relative flex h-11 w-full items-end gap-6 border-b border-border bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: BaseTabs.Tab.Props) {
  return (
    <BaseTabs.Tab
      className={cn(
        "relative z-10 h-11 px-0 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[active]:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function TabsIndicator({ className, ...props }: BaseTabs.Indicator.Props) {
  return (
    <BaseTabs.Indicator
      className={cn("absolute bottom-0 h-0.5 rounded-none bg-foreground transition-[left,width,transform]", className)}
      {...props}
    />
  );
}
