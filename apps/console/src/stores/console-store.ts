import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

export const runDetailTabs = ["workflow", "trace", "artifacts", "events"] as const;

export type RunDetailTab = (typeof runDetailTabs)[number];

type ConsoleStore = {
  runsSearchQuery: string;
  runDetailTabsByRunId: Record<string, RunDetailTab>;
  selectedTraceSpanByRunId: Record<string, string>;
  setRunsSearchQuery: (query: string) => void;
  setRunDetailTab: (runId: string, tab: RunDetailTab) => void;
  setSelectedTraceSpan: (runId: string, spanKey: string) => void;
};

export const useConsoleStore = create<ConsoleStore>((set) => ({
  runsSearchQuery: "",
  runDetailTabsByRunId: {},
  selectedTraceSpanByRunId: {},
  setRunsSearchQuery: (query) => set({ runsSearchQuery: query }),
  setRunDetailTab: (runId, tab) => set((state) => ({
    runDetailTabsByRunId: {
      ...state.runDetailTabsByRunId,
      [runId]: tab,
    },
  })),
  setSelectedTraceSpan: (runId, spanKey) => set((state) => ({
    selectedTraceSpanByRunId: {
      ...state.selectedTraceSpanByRunId,
      [runId]: spanKey,
    },
  })),
}));

export function useRunsSearchState() {
  return useConsoleStore(useShallow((state) => ({
    query: state.runsSearchQuery,
    setQuery: state.setRunsSearchQuery,
  })));
}

export function useRunDetailTabState(runId: string) {
  return useConsoleStore((state) => {
    const tab = state.runDetailTabsByRunId[runId];
    return isRunDetailTab(tab) ? tab : "workflow";
  });
}

export function useSetRunDetailTab() {
  return useConsoleStore((state) => state.setRunDetailTab);
}

export function useSelectedTraceSpanKey(runId: string) {
  return useConsoleStore((state) => state.selectedTraceSpanByRunId[runId]);
}

export function useSetSelectedTraceSpan() {
  return useConsoleStore((state) => state.setSelectedTraceSpan);
}

export function isRunDetailTab(value: unknown): value is RunDetailTab {
  return typeof value === "string" && runDetailTabs.includes(value as RunDetailTab);
}
