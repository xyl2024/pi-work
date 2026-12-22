import type { AgentMessage } from "@/lib/shared/types";
import type { AgentPhase } from "@/hooks/useAgentSession";
import { splitFinalAssistantBlocks } from "@/lib/shared/message-display";
import { PI_WORK_UI_RENDER_ACTION, PI_WORK_UI_TOOL_NAME } from "@/lib/shared/pi-work-ui-tool-types";
import {
  planAnchorRange,
  planRoundAnchors,
  sortedUniqueAnchors,
  type AnchorAvailability,
} from "@/lib/shared/chat-anchor-order";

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

export type TurnProcessItemKind = "structural" | "live_batch" | "system_prompt" | "retry" | "process";

export interface TurnProcessItemStep {
  kind: TurnProcessItemKind;
  index: number;
}

export interface TurnProcessPlanInput {
  userIdx: number;
  finalAssistantIdx: number;
  processMessageIndices: readonly number[];
  anchorIndices: readonly number[];
  availability: AnchorAvailability;
}

export function planTurnProcessItems(input: TurnProcessPlanInput): TurnProcessItemStep[] {
  const processAnchors = new Set(input.processMessageIndices);
  const anchors = sortedUniqueAnchors([input.userIdx, ...input.processMessageIndices, ...input.anchorIndices]).filter(
    (anchorIndex) => anchorIndex >= input.userIdx && anchorIndex < input.finalAssistantIdx,
  );
  const steps: TurnProcessItemStep[] = [];
  for (const anchorIndex of anchors) {
    const planned = planAnchorRange({
      windowStartVisibleIndex: input.userIdx,
      anchors: [anchorIndex],
      availability: {
        structural: (index) => index !== input.userIdx && Boolean(input.availability.structural?.(index)),
        live_batch: input.availability.live_batch,
        system_prompt: input.availability.system_prompt,
        retry: (index) => index !== input.userIdx && Boolean(input.availability.retry?.(index)),
      },
    }).items;
    for (const item of planned) steps.push({ kind: item.kind as TurnProcessItemKind, index: item.anchorIndex });
    if (processAnchors.has(anchorIndex)) steps.push({ kind: "process", index: anchorIndex });
  }
  if (input.availability.retry?.(input.finalAssistantIdx)) {
    steps.push({ kind: "retry", index: input.finalAssistantIdx });
  }
  return steps;
}

export interface RemainingAnchoredRecordsInput {
  windowStartVisibleIndex: number;
  retryAnchors: readonly number[];
  liveBatchAnchors: readonly number[];
}

export interface RemainingAnchoredRecord {
  kind: "live_batch" | "retry";
  anchorIndex: number;
}

export function planRemainingAnchoredRecords(input: RemainingAnchoredRecordsInput): RemainingAnchoredRecord[] {
  const retryAnchors = new Set(input.retryAnchors);
  const liveBatchAnchors = new Set(input.liveBatchAnchors);
  const plan = planRoundAnchors({
    windowStartVisibleIndex: input.windowStartVisibleIndex,
    anchors: [...retryAnchors, ...liveBatchAnchors],
    availability: {
      live_batch: (anchorIndex) => liveBatchAnchors.has(anchorIndex),
      retry: (anchorIndex) => retryAnchors.has(anchorIndex),
    },
  });
  const records: RemainingAnchoredRecord[] = [];
  for (const item of plan.items) {
    if (item.kind === "live_batch" || item.kind === "retry") {
      records.push({ kind: item.kind, anchorIndex: item.anchorIndex });
    }
  }
  return records;
}

export interface StreamingRemainingAnchoredRecords {
  beforeProcess: RemainingAnchoredRecord[];
  afterProcess: RemainingAnchoredRecord[];
}

export function splitStreamingTailRemainingRecords(
  records: readonly RemainingAnchoredRecord[],
  tailVisibleIndex: number,
): StreamingRemainingAnchoredRecords {
  const beforeProcess: RemainingAnchoredRecord[] = [];
  const afterProcess: RemainingAnchoredRecord[] = [];
  for (const record of records) {
    if (record.kind === "live_batch" && record.anchorIndex >= tailVisibleIndex) beforeProcess.push(record);
    else afterProcess.push(record);
  }
  return { beforeProcess, afterProcess };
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
