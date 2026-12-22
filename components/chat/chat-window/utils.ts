import type { AgentMessage } from "@/lib/shared/types";
import type { AgentPhase } from "@/hooks/useAgentSession";
import { splitFinalAssistantBlocks } from "@/lib/shared/message-display";
import { PI_WORK_UI_RENDER_ACTION, PI_WORK_UI_TOOL_NAME } from "@/lib/shared/pi-work-ui-tool-types";

const FILE_PATH_ARG_KEYS = ["path", "file_path", "filePath", "notebook_path", "notebookPath"] as const;

function extractFileBasename(args: Record<string, unknown> | undefined): string | null {
  if (!args) return null;
  for (const key of FILE_PATH_ARG_KEYS) {
    const value = args[key];
    if (typeof value === "string" && value.length > 0) {
      const basename = value.split(/[\\/]/).pop();
      if (basename) return basename;
    }
  }
  return null;
}

function describeToolCallAction(args: Record<string, unknown> | undefined): string | null {
  if (!args) return null;
  const description = typeof args.description === "string" ? args.description.trim() : "";
  return description ? description.slice(0, 60) : null;
}

function singleToolLabel(
  tool: { name: string; args?: Record<string, unknown> },
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  const name = tool.name;
  if (name === "bash" || name === "powershell" || name === "codemode") {
    const description = describeToolCallAction(tool.args);
    if (description) return t("Running {description}", { description });
  }
  if (name === "bash") return t("Running bash command...");
  const file = extractFileBasename(tool.args);
  if (name === "edit" || name === "write")
    return file ? t("Editing file {name}", { name: file }) : t("Running tool {name}", { name });
  if (name === "read" || name === "grep")
    return file ? t("Reading file {name}", { name: file }) : t("Running tool {name}", { name });
  return t("Running tool {name}", { name });
}

export function phaseLabel(
  phase: AgentPhase,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  if (phase?.kind === "running_tools") {
    const tools = phase.tools;
    if (tools.length === 0) return t("Running tool...");
    const latest = tools[tools.length - 1];
    const label = singleToolLabel(latest, t);
    if (tools.length > 1) return `${label} (+${tools.length - 1})`;
    return label;
  }
  if (phase?.kind === "waiting_model") return t("Waiting for model...");
  if (phase?.kind === "compacting") return t("Compacting context...");
  return t("Thinking...");
}

export function phaseLoaderVariant(phase: AgentPhase) {
  if (phase?.kind === "waiting_model") return "fold" as const;
  if (phase?.kind === "running_tools") return "rotor" as const;
  if (phase?.kind === "compacting") return "domino" as const;
  return "spark" as const;
}

export function isGroupAnchor(msg: AgentMessage): boolean {
  return msg.role === "user";
}

export function hasFinalAssistantAnswer(msg: AgentMessage): boolean {
  if (msg.role !== "assistant") return false;
  return splitFinalAssistantBlocks(msg).answerBlocks.some(
    (block) => block.type === "image" || (block.type === "text" && block.text.trim().length > 0),
  );
}

export function findFinalAssistantIndex(messages: AgentMessage[], userIdx: number, endIdx: number): number {
  for (let i = endIdx - 1; i > userIdx; i--) {
    if (hasFinalAssistantAnswer(messages[i])) return i;
  }
  for (let i = endIdx - 1; i > userIdx; i--) {
    if (messages[i]?.role === "assistant") return i;
  }
  return -1;
}

export type TurnProcessItemKind = "live_batch" | "system_prompt" | "retry" | "process";

export interface TurnProcessItemStep {
  kind: TurnProcessItemKind;
  index: number;
}

export function planTurnProcessItems(input: {
  userIdx: number;
  finalAssistantIdx: number;
  visibleProcessIndices: readonly number[];
}): TurnProcessItemStep[] {
  const visibleProcessIndexSet = new Set(input.visibleProcessIndices);
  const steps: TurnProcessItemStep[] = [];
  for (let i = input.userIdx; i < input.finalAssistantIdx; i++) {
    steps.push({ kind: "live_batch", index: i });
    if (i === input.userIdx || visibleProcessIndexSet.has(i)) {
      steps.push({ kind: "system_prompt", index: i });
    }
    if (i !== input.userIdx) steps.push({ kind: "retry", index: i });
    if (i !== input.userIdx && visibleProcessIndexSet.has(i)) {
      steps.push({ kind: "process", index: i });
    }
  }
  steps.push({ kind: "retry", index: input.finalAssistantIdx });
  return steps;
}

export function hasDisplayableProcessMessage(msg: AgentMessage): boolean {
  if (msg.role !== "assistant") return false;
  const blocks = msg.content ?? [];
  return blocks.some((block) => block.type === "thinking" || block.type === "toolCall");
}

export function carriesPiWorkUiCard(msg: AgentMessage): boolean {
  if (msg.role !== "assistant") return false;
  return (msg.content ?? []).some(
    (block) =>
      block.type === "toolCall" &&
      block.toolName === PI_WORK_UI_TOOL_NAME &&
      block.input?.action === PI_WORK_UI_RENDER_ACTION,
  );
}
