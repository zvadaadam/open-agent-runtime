export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export interface WorkflowMeta {
  name: string;
  description: string;
  inputs?: Record<string, string>;
  phases?: string[];
}

export interface ArtifactRef {
  name: string;
  path: string;
}

export interface AgentOptions {
  label?: string;
  role?: string;
  schema?: unknown;
  model?: string;
  sandbox?: "read-only" | "workspace-write" | "full-access";
  tools?: string[];
  metadata?: Record<string, unknown>;
}

export interface WorkflowBudget {
  agentCalls: number;
}

export interface WorkflowContext {
  args: Record<string, string>;
  budget: WorkflowBudget;
  agent<T = unknown>(prompt: string, options?: AgentOptions): Promise<T>;
  parallel<T>(tasks: Array<() => Promise<T>>, options?: { concurrency?: number }): Promise<T[]>;
  pipeline<T, U>(
    items: T[],
    ...stages: Array<(item: T | U, index: number) => Promise<U>>
  ): Promise<U[]>;
  phase(name: string): Promise<void>;
  log(message: string): Promise<void>;
  artifact(name: string, value: Json | string): Promise<ArtifactRef>;
  workflow<T = unknown>(harnessPath: string, args?: Record<string, string>): Promise<T>;
}

export interface AgentRequest {
  taskId: string;
  prompt: string;
  cwd: string;
  label: string;
  role?: string;
  schema?: unknown;
  model?: string;
  sandbox?: "read-only" | "workspace-write" | "full-access";
  tools?: string[];
  metadata?: Record<string, unknown>;
}

export interface AgentCapabilities {
  streaming: boolean;
  structuredOutput: boolean;
  resume: boolean;
  approvals: boolean;
  fileEdits: boolean;
  shell: boolean;
  worktreeIsolation: boolean;
  mcp: boolean;
  customTools: boolean;
}

export interface AgentAdapter {
  id: string;
  displayName: string;
  capabilities: AgentCapabilities;
  start(request: AgentRequest): AsyncIterable<AgentEvent>;
  resume?(request: AgentRequest): AsyncIterable<AgentEvent>;
  cancel?(taskId: string): Promise<void>;
}

export type AgentEvent =
  | { type: "adapter_raw_event"; taskId: string; adapter: string; payload: unknown }
  | { type: "adapter_raw_text"; taskId: string; adapter: string; stream: "stdout" | "stderr"; text: string }
  | { type: "text_delta"; taskId: string; text: string }
  | { type: "tool_call_started"; taskId: string; tool: string; callId: string; input?: unknown }
  | { type: "tool_call_completed"; taskId: string; callId: string; output?: unknown }
  | { type: "approval_requested"; taskId: string; approvalId: string; action: unknown }
  | { type: "file_changed"; taskId: string; path: string; changeType: "created" | "modified" | "deleted" }
  | { type: "task_completed"; taskId: string; finalText: string; structured?: unknown; usage?: Record<string, number> }
  | { type: "task_failed"; taskId: string; error: string };

export type WorkflowEvent =
  | { type: "workflow_started"; runId: string; harness: WorkflowMeta }
  | { type: "workflow_completed"; runId: string; final: unknown; cacheHits: number; cacheMisses: number }
  | { type: "phase"; name: string }
  | { type: "log"; message: string }
  | { type: "task_started"; taskId: string; stepKey: string; label: string; promptHash: string }
  | { type: "task_cached"; taskId: string; stepKey: string; label: string }
  | { type: "artifact"; name: string; path: string }
  | AgentEvent;

export interface WorkflowRunOptions {
  harnessPath: string;
  cwd?: string;
  runId?: string;
  runsRoot?: string;
  args?: Record<string, string>;
  adapter: AgentAdapter;
  concurrency?: number;
  onEvent?: (event: TimedWorkflowEvent) => void;
}

export interface TimedWorkflowEvent {
  seq: number;
  time: string;
  event: WorkflowEvent;
}

export interface WorkflowRunResult {
  runId: string;
  runDir: string;
  adapter: { id: string; displayName: string };
  final: unknown;
  cacheHits: number;
  cacheMisses: number;
  summaryPath: string;
}

export interface HarnessModule {
  meta: WorkflowMeta;
  sourceHash?: string;
  sourcePath?: string;
  run: (ctx: WorkflowContext) => Promise<unknown> | unknown;
}
