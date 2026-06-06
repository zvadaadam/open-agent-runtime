# Open Agent Workflow

Working definition: Open Agent Workflow is a portable workflow runtime for coding agents.

It is not one more agent. It is the execution layer that can run a harness. A
harness is the task-specific workflow program: the thing that says "fan out over
these files", "spawn one reviewer per endpoint", "verify every claim", "loop
until the flaky test has one surviving theory", or "run three agents and judge
their outputs".

In that model:

- Open Agent Workflow = the scheduler, journal, sandbox, event stream, budgets, and
  adapter protocol.
- Harness = the workflow script or graph that describes the process.
- Agent adapter = the driver that knows how to run Claude Code, Codex, Cursor,
  Pi, OpenAI Agents SDK, or another worker.
- Worker agent = one actual agent task spawned by the runtime.

The short answer to "could you use it with any harness you define?" is yes, if
the harness is written against the runtime API and the target agent exposes
enough control surface to run as a worker.

## Why This Name Works

"Open Agent Workflow" is broad, but that is also the point. It names the layer that is
missing between agent products and workflow frameworks.

Most existing tools bundle these concerns together:

- Claude Code dynamic workflows bundle the runtime into Claude Code.
- LangGraph bundles workflow definition and runtime in a Python/JS graph system.
- OpenAI Agents SDK bundles agent definitions, handoffs, tools, guardrails, and
  tracing inside an SDK.
- Cursor CLI, Pi, and Codex expose agent runtimes through CLI, SDK, JSON/RPC, or
  MCP-like interfaces.

Open Agent Workflow would be the neutral layer:

```text
user goal
  -> planner or saved harness
  -> Open Agent Workflow
  -> adapter: claude | codex | cursor | pi | openai-agents | local-cli
  -> worker agent runs
  -> journal + events + artifacts
  -> final synthesis
```

The useful subtitle would be:

> Open Agent Workflow: portable workflow runtime for coding agents.

## What Claude Code Dynamic Workflows Are Doing

From the installed local Claude Code binary, version `2.1.161`, dynamic
workflows appear to be implemented roughly like this:

1. The main Claude Code agent decides a workflow is appropriate only after an
   explicit workflow trigger, such as `ultracode`, "use a workflow", "fan out
   agents", a saved workflow command, or a skill/slash command that asks for a
   workflow.
2. The main agent writes a JavaScript workflow script.
3. Claude Code validates the workflow metadata.
4. Claude Code runs the script in a deterministic JavaScript VM context.
5. The script does not directly get filesystem or shell access.
6. The runtime injects workflow primitives into the script, especially:
   `agent`, `pipeline`, `parallel`, `phase`, `log`, `workflow`, `args`, and
   `budget`.
7. When the script calls `agent(prompt, opts)`, the runtime spawns a Claude
   workflow subagent with that prompt.
8. The subagent does the real work: reading files, running tests, searching, and
   returning text or structured output.
9. The runtime journals calls and results so a changed script can resume from
   the longest unchanged prefix of prior agent calls.
10. The UI can show workflow phases, agents, progress, usage, and results.

The important mental model:

```text
Claude main agent writes the harness.
Claude Code runtime interprets the harness.
Workflow subagents execute the work.
The runtime schedules, limits, journals, resumes, and displays the run.
```

The workflow JavaScript is not "Node.js with full power". It is closer to a
deterministic orchestration script with a tiny injected SDK.

## Core Design

Open Agent Workflow should copy the good parts of Claude's dynamic workflow design,
but make them portable.

### 1. Runtime Core

Responsibilities:

- Load a harness.
- Validate its metadata and declared inputs.
- Execute the harness in a deterministic trusted-code environment.
- Provide primitives like `agent()`, `parallel()`, `pipeline()`, `phase()`, and
  `log()`.
- Enforce budgets, concurrency caps, timeouts, and cancellation.
- Emit a structured event stream.
- Persist the journal for replay and resume.
- Return final outputs and artifacts.

The runtime core should not know how Codex or Cursor works internally. It should
only know the adapter interface.

### 2. Harness SDK

The harness SDK is the API workflow authors use.

Minimal TypeScript shape:

```ts
export const meta = {
  name: "auth-endpoint-audit",
  description: "Audit API endpoints for missing auth checks",
  inputs: {
    endpointGlob: "string",
  },
  phases: ["Discover", "Review", "Verify", "Report"],
};

export default async function run(ctx: WorkflowContext) {
  const { agent, pipeline, phase, log, args } = ctx;

  phase("Discover");
  const endpoints = await agent("List every API endpoint matching " + args.endpointGlob, {
    label: "endpoint-discovery",
    schema: {
      type: "object",
      properties: {
        endpoints: { type: "array", items: { type: "string" } },
      },
      required: ["endpoints"],
    },
  });

  phase("Review");
  const findings = await pipeline(
    endpoints.endpoints,
    (endpoint) =>
      agent(`Review ${endpoint} for missing authentication checks.`, {
        label: `review:${endpoint}`,
        role: "security-reviewer",
      }),
    (review) =>
      agent(`Try to disprove this auth finding:\n\n${review}`, {
        label: "verify-finding",
        role: "verifier",
      }),
  );

  phase("Report");
  return agent(`Synthesize a final report from these verified findings:\n\n${JSON.stringify(findings)}`, {
    label: "final-report",
  });
}
```

That is the "write your own workflow" experience. The user writes normal
TypeScript/JavaScript, but every non-deterministic or agentic operation goes
through the runtime.

### 3. Agent Adapter Interface

Every backend plugs into the same adapter contract.

```ts
export interface AgentAdapter {
  id: string;
  displayName: string;
  capabilities: AgentCapabilities;

  start(request: AgentRequest): AsyncIterable<AgentEvent>;
  resume?(request: ResumeRequest): AsyncIterable<AgentEvent>;
  cancel?(taskId: string): Promise<void>;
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

export interface AgentRequest {
  prompt: string;
  cwd: string;
  model?: string;
  role?: string;
  label?: string;
  schema?: unknown;
  sandbox?: "read-only" | "workspace-write" | "full-access";
  approvalPolicy?: "never" | "on-request" | "untrusted";
  tools?: string[];
  metadata?: Record<string, unknown>;
}
```

The runtime primitive `agent(prompt, opts)` becomes a normalized request to one
of these adapters.

### 4. Event Protocol

Adapters should normalize their native output into one event stream.

```ts
type AgentEvent =
  | { type: "task_started"; taskId: string; label?: string }
  | { type: "text_delta"; taskId: string; text: string }
  | { type: "tool_call_started"; taskId: string; tool: string; callId: string; input?: unknown }
  | { type: "tool_call_completed"; taskId: string; callId: string; output?: unknown }
  | { type: "approval_requested"; taskId: string; approvalId: string; action: unknown }
  | { type: "file_changed"; taskId: string; path: string; changeType: "created" | "modified" | "deleted" }
  | { type: "artifact"; taskId: string; name: string; path?: string; content?: unknown }
  | { type: "task_completed"; taskId: string; finalText: string; structured?: unknown }
  | { type: "task_failed"; taskId: string; error: string };
```

This is what makes a workflow UI portable. Claude, Codex, Cursor, and Pi all
emit different native events, but Open Agent Workflow can show one shared view:
phases, workers, tool calls, edits, approvals, tokens, and outputs.

### 5. Journal And Replay

This is the part that makes the runtime feel serious rather than like a simple
`Promise.all()`.

Every runtime operation gets a stable identity:

```text
hash(previous_step_key, primitive_name, prompt, stable_options, input_artifact_ids)
```

For each step, write:

```json
{"event":"started","stepKey":"...","primitive":"agent","label":"review:auth.ts"}
{"event":"result","stepKey":"...","resultRef":"artifact://...","usage":{"tokens":12345}}
```

On resume:

- If a step key matches the journal, return the cached result.
- If a step changed, rerun that step and everything downstream.
- If an agent failed midway, resume it only if the adapter supports native
  resume; otherwise rerun from the last completed step.

This is exactly the right idea to borrow from Claude Code dynamic workflows:
make workflow code editable, but do not throw away completed agent work when the
early steps are unchanged.

### 6. Deterministic Workflow Harness

Harness code should be deterministic and treated as trusted project code. A
Node VM is useful for shaping the runtime surface, but it is not a hard
untrusted-code security sandbox.

Allowed:

- Pure computation.
- JSON manipulation.
- Loops, branches, maps, filters.
- Calls to runtime primitives.

Disallowed by default:

- Direct filesystem access.
- Direct shell execution.
- Direct network access.
- Raw time and randomness.
- Loading arbitrary native modules.

Reason: if workflow code can do anything, replay becomes meaningless. The worker
agents can run tools through controlled permissions; the harness should mostly
coordinate.

This is also how Claude's workflow model seems to work locally: the script is a
controller, while subagents perform tool work.

## Adapter Feasibility

### Claude Code

Claude Code dynamic workflows are not exposed as a stable public adapter in the
same way Codex app-server or Pi RPC are. Locally, Claude Code already has the
runtime internally.

Practical integration options:

- Treat Claude Code itself as the workflow product, not a backend.
- Invoke `claude` in headless mode if suitable output controls exist for the
  task.
- Do not depend on Claude's internal Workflow tool as a public API unless
  Anthropic exposes it.

Verdict: great reference design; uncertain portable adapter.

### Codex

Codex is a strong adapter candidate.

Available surfaces from the local official Codex manual:

- `codex app-server`: JSON-RPC 2.0 over stdio, websocket, or Unix socket.
- Codex SDK: TypeScript and Python libraries for starting/resuming threads and
  running turns.
- `codex mcp-server`: exposes Codex as MCP tools, including starting and
  continuing Codex sessions.
- Codex subagents: native parallel spawned agents inside Codex itself.

Best adapter path:

1. Use the Codex SDK for direct programmatic control when Open Agent Workflow runs in
   Python or TypeScript.
2. Use app-server when building a rich UI that needs streamed events, approvals,
   threads, and item-level updates.
3. Use `codex mcp-server` when orchestrating from the OpenAI Agents SDK or any
   MCP-capable runtime.

Verdict: strong first-class adapter target.

### OpenAI Agents SDK

The Agents SDK is more of an orchestration SDK than a coding-agent process, but
it is still useful inside Open Agent Workflow.

Useful pieces:

- Agents with instructions, tools, MCP servers, handoffs, guardrails, sessions,
  and structured outputs.
- Runner APIs for normal, sync, and streamed runs.
- Built-in tracing with spans for LLM generations, tool calls, handoffs, and
  guardrails.
- MCP integration, including local stdio servers.

Best adapter path:

- Use it as an in-process adapter for non-coding workers, reviewers, judges, and
  synthesis agents.
- Use it as a manager layer that calls Codex through Codex MCP.
- Export Open Agent Workflow spans into Agents SDK tracing if the project wants the
  OpenAI traces dashboard.

Verdict: excellent for generic workers and manager agents; not by itself a full
  repo-editing coding-agent backend unless paired with tools or Codex.

### Cursor CLI

Cursor CLI is a decent adapter if you treat it as a subprocess worker.

Official docs describe:

- `cursor-agent -p` / `--print` for non-interactive runs.
- `--output-format json` for final structured-ish result.
- `--output-format stream-json` for NDJSON event streams.
- `--resume` for prior conversations.
- `--force` for direct file changes in print/headless mode.
- MCP and rules support.

Best adapter path:

- Spawn `cursor-agent -p --output-format stream-json ...`.
- Parse NDJSON.
- Convert system, assistant, tool_call, and result events into Open Agent Workflow
  events.
- Use `--resume` when continuing prior session IDs.

Verdict: workable CLI adapter; less precise than app-server/SDK adapters.

### Pi

Pi is a surprisingly strong adapter candidate.

Official docs describe:

- TypeScript SDK via `@earendil-works/pi-coding-agent`.
- `createAgentSession()` and `createAgentSessionRuntime()`.
- RPC mode over stdin/stdout JSONL with streamed events.
- Custom tools, extensions, commands, session persistence, and UI sub-protocols.
- Ability to build custom tools that spawn subagents.

Best adapter path:

- Use the TypeScript SDK when Open Agent Workflow runs in Node.
- Use `pi --mode rpc --no-session` for language-agnostic process isolation.
- Map Pi session events to Open Agent Workflow events.
- Optionally implement Open Agent Workflow itself as a Pi extension, but that would
  make Pi the host rather than just one adapter.

Verdict: strong adapter target, especially for OSS experimentation.

### LangGraph

LangGraph overlaps with this, but the emphasis is different.

LangGraph is an orchestration framework and runtime for stateful long-running
agents. It already has graphs, persistence, durable execution, interrupts, and
human-in-the-loop patterns.

Open Agent Workflow should not try to beat LangGraph as a general graph framework.
The better niche is:

- coding-agent focused,
- harness-generated or harness-authored,
- portable across existing agent products,
- event-normalizing,
- worktree/sandbox/approval aware,
- replayable at the agent-call boundary,
- usable from JavaScript/TypeScript without forcing a graph DSL.

Potential integration:

- LangGraph can be one harness type.
- Open Agent Workflow can call a LangGraph graph as a workflow step.
- LangGraph nodes can call Open Agent Workflow workers.

Verdict: adjacent, not the enemy. Open Agent Workflow should be more like the portable
execution substrate for coding-agent teams.

## Harness Types

Open Agent Workflow does not need to force one harness style.

Supported harnesses could include:

- JavaScript/TypeScript module harnesses.
- YAML runbooks compiled into JS.
- LangGraph graphs.
- OpenAI Agents SDK manager agents.
- Saved natural-language plans compiled to workflows.
- Visual workflow definitions later.

The common contract is that each harness must compile down to runtime
primitives: `agent`, `parallel`, `pipeline`, `phase`, `log`, `artifact`,
`approval`, and `workflow`.

## MVP Shape

Build v0 in Node/TypeScript.

Package layout:

```text
open-agent-workflow/
  packages/
    core/                # event model, run model, insight contracts, shared types
    sdk/                 # defineWorkflow, context types, schema helpers
    runtime/             # scheduler, journal, harness VM, cache/replay, store
    adapters/            # mock, Codex, Claude Code, Ollama, future providers
    server/              # stable run API over local or cloud storage
    viewer-static/       # static/local HTML renderer and export fallback
    cli/                 # public @zvadaadam/agent-workflow package and binary
  apps/
    viewer/              # API-first product viewer app boundary
```

MVP command:

```bash
agent-workflow run ./workflows/auth-audit.ts \
  --adapter codex \
  --cwd /path/to/repo \
  --arg endpointGlob='src/**/*.ts' \
  --concurrency 6
```

MVP runtime primitives:

```ts
agent(prompt, options?)
parallel(tasks, options?)
pipeline(items, ...stages)
phase(name)
log(message)
artifact(name, value)
workflow(nameOrPath, args?)
```

MVP storage:

- `.agent-runtime/runs/<run-id>/events.jsonl`
- `.agent-runtime/runs/<run-id>/journal.jsonl`
- `.agent-runtime/runs/<run-id>/artifacts/`
- `.agent-runtime/runs/<run-id>/summary.json`

MVP UI:

- CLI live status first.
- Local web viewer over the same run API that cloud will eventually serve.
- Static export should reuse the same viewer contract with embedded JSON.

## First Three Example Workflows

### 1. Codebase Security Fanout

```text
discover endpoints
  -> one reviewer per endpoint
  -> one verifier per finding
  -> final report
```

This proves fanout, structured output, verification, and synthesis.

### 2. Flaky Test Investigator

```text
reproduce failure loop
  -> propose theories
  -> test theories in isolated worktrees
  -> stop when one theory explains evidence
```

This proves looping, worktree isolation, budgets, and stop conditions.

### 3. Multi-Agent Migration

```text
map call sites
  -> split by package
  -> implement in worktrees
  -> run package tests
  -> reviewer agent checks diffs
  -> merge plan
```

This proves editing, isolation, test running, conflict handling, and review.

## What Makes This Valuable As OSS

The value is not "LangGraph but again".

The value is a portable process layer for coding agents:

- One harness can run with Codex today and Cursor/Pi tomorrow.
- Agent outputs are normalized into a common event stream.
- The runtime owns replay, budget, approval, isolation, and observability.
- Harnesses become shareable assets, similar to skills but executable.
- Teams can review the process, not just the final answer.

The open-source wedge:

1. Start with subprocess adapters for Cursor and Pi plus SDK adapter for Codex.
2. Make workflow runs inspectable and resumable.
3. Publish a few excellent coding harnesses.
4. Add adapter capability negotiation.
5. Let people bring their own harness format.

## Sharp Edges

- True portability is limited by each backend's capabilities.
- Some CLIs expose final text but not enough structured events.
- Approval flows differ a lot between tools.
- File-edit attribution can be messy when agents edit directly.
- Worktree management must be very conservative to avoid losing user changes.
- Structured output support varies.
- Replay is only exact if nondeterminism is routed through the runtime.
- Model-specific prompts will still matter; adapters need prompt shims.

## My Proposed Definition

Open Agent Workflow is:

> a deterministic, replayable orchestration runtime for spawning and supervising
> coding-agent workers across multiple backends.

A harness is:

> a workflow program that runs inside Open Agent Workflow and defines the process for a
> task.

An adapter is:

> a backend driver that turns `agent()` calls into real worker-agent runs on
> Codex, Claude, Cursor, Pi, OpenAI Agents SDK, or another system.

That vocabulary is clean enough to build around.

## Sources Checked

- Local Claude Code binary/version discovered with `claude --version`
- Local Codex official manual generated by the OpenAI docs skill
- OpenAI Agents SDK docs: https://openai.github.io/openai-agents-python/
- OpenAI Agents SDK tracing: https://openai.github.io/openai-agents-python/tracing/
- Cursor CLI docs: https://docs.cursor.com/en/cli/overview
- Cursor output format docs: https://docs.cursor.com/en/cli/reference/output-format
- Pi SDK docs: https://pi.dev/docs/latest/sdk
- Pi RPC docs: https://pi.dev/docs/latest/rpc
- Pi extensions docs: https://pi.dev/docs/latest/extensions
- LangGraph overview: https://docs.langchain.com/oss/javascript/langgraph/overview
- LangGraph durable execution: https://docs.langchain.com/oss/python/langgraph/durable-execution
