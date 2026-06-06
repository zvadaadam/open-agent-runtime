import { useState, type ReactNode } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  Copy,
  FileCode2,
  Play,
  Terminal,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import { ConsolePage, ConsolePageBody, ConsolePageHeader } from "@/components/shell/console-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const skillCommands = [
  "Use $agent-workflow-author from skills/agent-workflow-author to create and run a workflow.",
  "Use $agent-workflow-debugger from skills/agent-workflow-debugger to inspect a failed or confusing run.",
];

const timelineSteps = [
  {
    icon: Terminal,
    title: "Add the CLI",
    detail: "Install the runtime package in the coding workspace, or use the local checkout while developing this repo.",
    commands: ["npm install -D @zvadaadam/agent-workflow", "npx agent-workflow guide"],
  },
  {
    icon: Workflow,
    title: "Load the workflow skills",
    detail: "Point the coding agent at the repo-native author and debugger skills.",
    commands: skillCommands,
  },
  {
    icon: Bot,
    title: "Ask the agent for a harness",
    detail: "Use the author skill to choose the workflow pattern, write the file, and keep the runtime constraints intact.",
    commands: ["Use $agent-workflow-author to create workflows/auth-audit.workflow.js and run it with the console."],
  },
  {
    icon: FileCode2,
    title: "Review the workflow file",
    detail: "Check that metadata is first, phases are runtime calls, workers have stable labels, and evidence is persisted.",
    checks: ["literal meta first", "ctx.phase for visible steps", "ctx.parallel uses thunks", "ctx.artifact for evidence"],
  },
  {
    icon: Play,
    title: "Run and inspect",
    detail: "Run with --ui so this console follows the workflow, then use the debugger skill if the run is confusing.",
    commands: ["npx agent-workflow run workflows/auth-audit.workflow.js --adapter codex --ui"],
  },
];

const agentInstruction = `Use Open Agent Workflow when the task is large, repetitive, parallel, adversarial, or needs independent verification.

Create a trusted project workflow file named workflows/<task>.workflow.js.

Rules:
- Put export const meta = { name, description, phases } as the first statement.
- Keep workflow code plain JavaScript. Do not use imports, require(), Date.now(), Math.random(), or new Date().
- Use await ctx.phase(name) for visible runtime phases.
- Use ctx.parallel([...]) with thunks: () => ctx.agent(...). Do not pass already-started promises.
- Give every ctx.agent call a short stable label.
- Persist important evidence with await ctx.artifact(name, value).
- Await every ctx.agent, ctx.parallel, ctx.pipeline, and ctx.workflow call before returning.
- Treat the harness as trusted project code, not a secure sandbox.

After creating the file, run:
npx agent-workflow run workflows/<task>.workflow.js --adapter codex --ui

Return the console URL and summarize the run result.`;

const workflowExample = `export const meta = {
  name: "auth-audit",
  description: "Find missing authorization checks and verify the findings.",
  phases: ["Map endpoints", "Review", "Verify", "Report"],
};

export default async function run(ctx) {
  const target = ctx.args.target ?? "apps/api";

  await ctx.phase("Map endpoints");
  const areas = ["routes", "middleware", "policies"];

  await ctx.phase("Review");
  const reviews = await ctx.parallel(
    areas.map((area) => () =>
      ctx.agent(
        [
          "Inspect " + target + " for missing authorization checks.",
          "Focus on " + area + ".",
          "Return concrete file paths, evidence, and false-positive risks.",
        ].join("\\n"),
        { label: area + "-reviewer", sandbox: "read-only" },
      ),
    ),
  );

  await ctx.phase("Verify");
  const verification = await ctx.agent(
    [
      "Review these candidate findings.",
      "Reject weak claims and keep only issues with direct evidence.",
      JSON.stringify(reviews),
    ].join("\\n\\n"),
    { label: "verifier", sandbox: "read-only" },
  );

  await ctx.phase("Report");
  const artifact = await ctx.artifact("auth-audit-report", {
    target,
    reviews,
    verification,
  });

  return {
    target,
    artifact: artifact.path,
    summary: verification,
  };
}`;

export function CreateWorkflowPage() {
  return (
    <ConsolePage className="max-w-[1080px] md:px-8">
      <ConsolePageHeader className="pb-5">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Workflow authoring</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-normal">Create workflow</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            Add the runtime, give the agent the workflow skills, create a trusted harness, and inspect the run here.
          </p>
        </div>
      </ConsolePageHeader>

      <ConsolePageBody className="py-0">
        <WorkflowTimeline />

        <section className="border-b border-border">
          <ReferenceDisclosure
            icon={Bot}
            title="Agent instruction"
            description="Paste this when the agent cannot load the repo skill directly."
          >
            <CodeBlock code={agentInstruction} />
          </ReferenceDisclosure>

          <ReferenceDisclosure
            icon={FileCode2}
            title="Minimal workflow file"
            description="Copy this when you want a known-good starting harness."
          >
            <CodeBlock code={workflowExample} />
          </ReferenceDisclosure>
        </section>
      </ConsolePageBody>
    </ConsolePage>
  );
}

function WorkflowTimeline() {
  return (
    <section className="border-b border-border">
      <div className="py-4">
        <p className="text-xs font-medium uppercase text-muted-foreground">Recommended path</p>
        <h2 className="mt-1 text-base font-semibold">From empty workspace to inspectable run</h2>
      </div>
      <ol className="grid">
        {timelineSteps.map((step, index) => (
          <TimelineStep key={step.title} step={step} index={index} isLast={index === timelineSteps.length - 1} />
        ))}
      </ol>
    </section>
  );
}

function TimelineStep({
  step,
  index,
  isLast,
}: {
  step: {
    icon: LucideIcon;
    title: string;
    detail: string;
    commands?: string[];
    checks?: string[];
  };
  index: number;
  isLast: boolean;
}) {
  const Icon = step.icon;

  return (
    <li className="grid grid-cols-[36px_minmax(0,1fr)] gap-3 border-t border-border py-4">
      <div className="relative flex justify-center">
        {!isLast ? <span className="absolute bottom-0 top-11 w-px bg-border" /> : null}
        <span className="relative z-10 grid size-7 place-items-center rounded-md bg-muted text-foreground">
          <Icon size={15} />
        </span>
      </div>
      <div className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase text-muted-foreground">Step {index + 1}</p>
            <h3 className="mt-0.5 text-sm font-semibold">{step.title}</h3>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{step.detail}</p>
          </div>
        </div>
        {step.commands ? <CommandList commands={step.commands} compact /> : null}
        {step.checks ? (
          <div className="flex flex-wrap gap-1.5">
            {step.checks.map((check) => (
              <Badge key={check} tone="neutral">{check}</Badge>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ReferenceDisclosure({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <details className="group border-t border-border text-card-foreground">
      <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 marker:hidden">
        <span className="flex min-w-0 items-start gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-foreground">
            <Icon size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
          </div>
        </span>
        <ChevronDown className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" size={16} />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}

function CommandList({ commands, compact = false }: { commands: string[]; compact?: boolean }) {
  return (
    <div className="grid gap-2">
      {commands.map((command) => (
        <CopyableSnippet key={command} value={command} compact={compact} />
      ))}
    </div>
  );
}

function CopyableSnippet({ value, compact = false }: { value: string; compact?: boolean }) {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)_32px] items-center gap-2 rounded-md bg-muted/45 pl-3 pr-1 text-foreground ring-1 ring-border ${compact ? "py-1" : "py-2"}`}
    >
      <code className="min-w-0 overflow-x-auto whitespace-pre font-mono text-xs leading-6">{value}</code>
      <CopyButton value={value} />
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  const lines = code.split("\n");

  return (
    <div className="overflow-hidden rounded-md bg-muted/35 ring-1 ring-border">
      <div className="flex items-center justify-end border-b border-border bg-card/70 px-2 py-1.5">
        <CopyButton value={code} label="Copy block" />
      </div>
      <div className="max-h-[520px] overflow-auto font-mono text-xs leading-5">
        <ol className="min-w-max py-3">
          {lines.map((line, index) => (
            <li key={`${index}-${line}`} className="grid grid-cols-[42px_minmax(0,1fr)] gap-3 px-3">
              <span className="select-none text-right text-muted-foreground">{index + 1}</span>
              <code className="whitespace-pre">{line || " "}</code>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Copy;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      onClick={async () => {
        try {
          await window.navigator.clipboard?.writeText(value);
        } catch {
          return;
        }
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      }}
    >
      <Icon size={14} />
    </Button>
  );
}
