import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type NodeMouseHandler,
  type OnSelectionChangeFunc,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { WorkflowRunInsight } from "@zvadaadam/agent-workflow-core";
import { LocateFixed, Maximize2, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

import {
  defaultWorkflowEdgeOptions,
  type GraphElements,
  workflowFitViewOptions,
  WorkflowGraphLayout,
  workflowNodeColor,
  type WorkflowFlowEdge,
  type WorkflowFlowNode,
} from "./workflow-graph-model";
import { workflowNodeTypes } from "./workflow-graph-node";

export function WorkflowGraph({ run }: { run: WorkflowRunInsight }) {
  const graph = useMemo(() => new WorkflowGraphLayout(run).build(), [run]);

  return (
    <ReactFlowProvider>
      <WorkflowGraphCanvas run={run} graph={graph} />
    </ReactFlowProvider>
  );
}

function WorkflowGraphCanvas({ run, graph }: { run: WorkflowRunInsight; graph: GraphElements }) {
  const { fitView } = useReactFlow<WorkflowFlowNode, WorkflowFlowEdge>();
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowFlowNode>(graph.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<WorkflowFlowEdge>(graph.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(graph.nodes[0]?.id ?? null);
  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedConnections = useMemo(() => countConnections(edges, selectedNodeId), [edges, selectedNodeId]);

  useEffect(() => {
    setNodes(graph.nodes);
    setEdges(graph.edges);
    setSelectedNodeId((current) => graph.nodes.find((node) => node.id === current)?.id ?? graph.nodes[0]?.id ?? null);

    const frame = window.requestAnimationFrame(() => {
      void fitView({ ...workflowFitViewOptions, duration: 180 });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [fitView, graph, setEdges, setNodes]);

  const handleNodeClick = useCallback<NodeMouseHandler<WorkflowFlowNode>>((_event, node) => {
    setSelectedNodeId(node.id);
  }, []);

  const handleSelectionChange = useCallback<OnSelectionChangeFunc<WorkflowFlowNode, WorkflowFlowEdge>>(({ nodes: selectedNodes }) => {
    setSelectedNodeId(selectedNodes.at(-1)?.id ?? null);
  }, []);

  const fitGraph = useCallback(() => {
    void fitView({ ...workflowFitViewOptions, duration: 180 });
  }, [fitView]);

  const resetLayout = useCallback(() => {
    setNodes(graph.nodes);
    setEdges(graph.edges);
    void window.requestAnimationFrame(() => {
      void fitView({ ...workflowFitViewOptions, duration: 180 });
    });
  }, [fitView, graph, setEdges, setNodes]);

  const focusSelected = useCallback(() => {
    if (!selectedNodeId) return;
    void fitView({
      nodes: [{ id: selectedNodeId }],
      padding: 0.38,
      maxZoom: 1.18,
      duration: 180,
    });
  }, [fitView, selectedNodeId]);

  return (
    <div className="flex min-h-[520px] flex-1 flex-col overflow-hidden border-y border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase text-muted-foreground">Workflow graph</p>
          <h2 className="mt-1 break-words text-sm font-semibold [overflow-wrap:anywhere]">{run.harness}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone="neutral">{formatNumber(run.agentCompletions)} completed</Badge>
          <Badge tone={run.cachedAgents > 0 ? "info" : "neutral"}>{formatNumber(run.cachedAgents)} cached</Badge>
          <Badge tone={run.artifacts > 0 ? "good" : "neutral"}>{formatNumber(run.artifacts)} artifacts</Badge>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 p-2.5">
        <WorkflowGraphInspector node={selectedNode} connections={selectedConnections} />
        <div className="flex shrink-0 gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={fitGraph}>
            <Maximize2 size={14} />
            Fit
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={focusSelected} disabled={!selectedNode}>
            <LocateFixed size={14} />
            Focus
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={resetLayout}>
            <RotateCcw size={14} />
            Reset
          </Button>
        </div>
      </div>
      <div className="workflow-react-flow min-h-[430px] flex-1 bg-muted/10">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={workflowNodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={handleNodeClick}
          onPaneClick={() => setSelectedNodeId(null)}
          onSelectionChange={handleSelectionChange}
          defaultEdgeOptions={defaultWorkflowEdgeOptions}
          fitView
          fitViewOptions={workflowFitViewOptions}
          minZoom={0.2}
          maxZoom={1.55}
          nodesConnectable={false}
          edgesFocusable={false}
          elementsSelectable
          selectNodesOnDrag={false}
          panOnScroll
          snapToGrid
          snapGrid={[12, 12]}
          zoomOnDoubleClick={false}
          onlyRenderVisibleElements
          colorMode="light"
          proOptions={{ hideAttribution: true }}
          aria-label={`${run.harness} workflow graph`}
        >
          <Background variant={BackgroundVariant.Dots} gap={18} size={1.05} color="var(--border)" />
          <Controls showInteractive={false} position="bottom-left" fitViewOptions={workflowFitViewOptions} />
          <MiniMap
            pannable
            zoomable
            position="bottom-right"
            nodeBorderRadius={6}
            nodeColor={(node) => workflowNodeColor(node as WorkflowFlowNode)}
            maskColor="color-mix(in oklch, var(--background) 68%, transparent)"
            style={{ width: 132, height: 88 }}
          />
          <Panel position="top-left" className="pointer-events-none hidden md:block">
            <div className="rounded-md border border-border bg-background/95 px-2.5 py-1.5 text-xs text-muted-foreground shadow-sm">
              {formatNumber(graph.nodes.length)} nodes / {formatNumber(graph.edges.length)} edges
            </div>
          </Panel>
        </ReactFlow>
      </div>
    </div>
  );
}

function WorkflowGraphInspector({
  node,
  connections,
}: {
  node: WorkflowFlowNode | null;
  connections: { incoming: number; outgoing: number };
}) {
  if (!node) {
    return (
      <div className="min-w-0 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">No node selected</span>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <div className="min-w-48 max-w-full">
        <p className="text-[10px] font-medium uppercase text-muted-foreground">Selected node</p>
        <h3 className="truncate text-sm font-semibold">{node.data.label}</h3>
      </div>
      <dl className="flex min-w-0 flex-wrap gap-1.5">
        <InspectorMetric label="kind" value={node.data.kind} />
        <InspectorMetric label="status" value={node.data.status} />
        <InspectorMetric label="in" value={formatNumber(connections.incoming)} />
        <InspectorMetric label="out" value={formatNumber(connections.outgoing)} />
        {node.data.metrics.slice(0, 3).map((metric) => (
          <InspectorMetric key={`${metric.label}-${metric.value}`} label={metric.label} value={metric.value} />
        ))}
      </dl>
    </div>
  );
}

function InspectorMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-20 rounded-md border border-border bg-background px-2.5 py-1.5 shadow-sm">
      <dt className="truncate text-[10px] font-medium uppercase tracking-normal text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-xs font-semibold">{value}</dd>
    </div>
  );
}

function countConnections(edges: WorkflowFlowEdge[], nodeId: string | null): { incoming: number; outgoing: number } {
  if (!nodeId) return { incoming: 0, outgoing: 0 };
  return edges.reduce((counts, edge) => ({
    incoming: counts.incoming + (edge.target === nodeId ? 1 : 0),
    outgoing: counts.outgoing + (edge.source === nodeId ? 1 : 0),
  }), { incoming: 0, outgoing: 0 });
}
