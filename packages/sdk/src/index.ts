import type { HarnessModule, WorkflowContext, WorkflowMeta } from "@zvadaadam/agent-workflow-core";

export { formatWorkflowAuthoringGuide, WORKFLOW_AUTHORING_GUIDELINES } from "./guidance.js";

export type WorkflowRunFunction<TFinal = unknown> = (
  ctx: WorkflowContext,
) => Promise<TFinal> | TFinal;

export interface DefinedWorkflow<TFinal = unknown> {
  meta: WorkflowMeta;
  run: WorkflowRunFunction<TFinal>;
}

export function defineWorkflow<TFinal = unknown>(
  meta: WorkflowMeta,
  run: WorkflowRunFunction<TFinal>,
): DefinedWorkflow<TFinal> {
  return { meta, run };
}

export function asHarnessModule(workflow: DefinedWorkflow): HarnessModule {
  return workflow;
}

export type {
  AgentOptions,
  ArtifactRef,
  Json,
  WorkflowBudget,
  WorkflowContext,
  WorkflowMeta,
} from "@zvadaadam/agent-workflow-core";
