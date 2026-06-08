import type { ReactNode } from "react";
import {
  CircleDot,
  Command,
  ListTree,
  LoaderCircle,
  Plus,
} from "lucide-react";
import type { WorkflowInsightsReport } from "@zvadaadam/agent-workflow-core";
import { Link } from "@tanstack/react-router";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarProvider,
  SidebarRail,
} from "@/components/ui/sidebar";

export interface AppShellProps {
  report: WorkflowInsightsReport | undefined;
  selectedRunId?: string;
  activeSection?: "runs" | "create";
  children: ReactNode;
}

export function AppShell({ report, selectedRunId, activeSection = "runs", children }: AppShellProps) {
  const orderedRuns = report ? orderRunsForNavigation(report.runs) : [];
  const activeRuns = orderedRuns.filter((run) => run.status === "running");
  const recentRuns = orderedRuns.filter((run) => run.status !== "running").slice(0, 10);

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader className="gap-3">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="lg" tooltip="Agent Workflow">
                <Link to="/runs" className="min-w-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                    <Command size={16} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">Agent Workflow</span>
                    <span className="block truncate text-xs text-sidebar-foreground/70">Console</span>
                  </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Console</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={activeSection === "create"} tooltip="Create workflow">
                    <Link to="/workflows/new">
                      <Plus size={16} />
                      <span>Create workflow</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={activeSection === "runs"} tooltip="Workflows">
                    <Link to="/runs">
                      <ListTree size={16} />
                      <span>Workflows</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {activeRuns.length > 0 ? (
            <SidebarGroup>
              <SidebarGroupLabel>Active workflow</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {activeRuns.map((run) => (
                    <SidebarMenuItem key={run.runId}>
                      <SidebarMenuButton
                        asChild
                        isActive={selectedRunId === run.runId}
                        tooltip={run.runId}
                        className="h-12 items-start"
                      >
                        <Link to="/runs/$runId" params={{ runId: run.runId }} className="min-w-0">
                          <LoaderCircle className="shrink-0 animate-spin text-status-info" size={16} />
                          <span className="min-w-0">
                            <span className="block truncate">{run.runId}</span>
                            <span className="block truncate text-xs text-sidebar-foreground/65">
                              {run.adapter} / seq {run.maxSeq}
                            </span>
                          </span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ) : null}
          <SidebarGroup className="min-h-0 flex-1">
            <SidebarGroupLabel>Recent workflows</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {report ? (
                  recentRuns.length > 0 ? (
                    recentRuns.map((run) => (
                      <SidebarMenuItem key={run.runId}>
                        <SidebarMenuButton
                          asChild
                          isActive={selectedRunId === run.runId}
                          tooltip={run.runId}
                          className="h-12 items-start"
                        >
                          <Link to="/runs/$runId" params={{ runId: run.runId }} className="min-w-0">
                            <CircleDot className={runStatusDotClass(run.product.status)} size={16} />
                            <span className="min-w-0">
                              <span className="block truncate">{run.runId}</span>
                              <span className="block truncate text-xs text-sidebar-foreground/65">
                                {run.adapter} / {run.product.status}
                              </span>
                            </span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))
                  ) : (
                    <SidebarMenuItem>
                      <div className="rounded-md px-2 py-3 text-xs text-sidebar-foreground/65">
                        No runs recorded yet.
                      </div>
                    </SidebarMenuItem>
                  )
                ) : (
                  Array.from({ length: 5 }).map((_, index) => (
                    <SidebarMenuSkeleton key={index} showIcon />
                  ))
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarRail />
      </Sidebar>

      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

type NavigationRun = WorkflowInsightsReport["runs"][number];

function orderRunsForNavigation(runs: NavigationRun[]): NavigationRun[] {
  return [...runs].sort((left, right) => {
    if (left.status === "running" && right.status !== "running") return -1;
    if (right.status === "running" && left.status !== "running") return 1;
    return Date.parse(right.startedAt) - Date.parse(left.startedAt);
  });
}

function runStatusDotClass(status: string): string {
  if (status === "failed") return "text-status-danger";
  if (status === "running") return "text-status-info";
  if (status === "inconclusive") return "text-status-warn";
  return "text-status-good";
}
