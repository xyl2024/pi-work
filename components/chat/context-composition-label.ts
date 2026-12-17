import type { ContextBucketId, MessageCompositionLeafId } from "@/lib/shared/context-composition";
import { SYSTEM_PROMPT_SEGMENT_LABEL_KEYS } from "@/lib/shared/system-prompt-segments";

export const CONTEXT_BUCKET_LABELS: Record<ContextBucketId, string> = {
  "system-prompt": "System prompt",
  "system-tools": "System tool definitions",
  skills: "Skills",
  messages: "Messages",
};

export const CONTEXT_BUCKET_COLORS: Record<ContextBucketId, string> = {
  "system-prompt": "#a855f7",
  "system-tools": "#3b82f6",
  skills: "#f59e0b",
  messages: "#10b981",
};

export const MESSAGE_ROW_LABELS: Record<MessageCompositionLeafId, string> = {
  "user-text": "User-side text (incl. bash, custom)",
  "assistant-text": "Assistant text",
  thinking: "Thinking",
  "tool-call": "Tool call arguments",
  "tool-result": "Tool results",
  "compaction-summary": "Compaction summary",
  "branch-summary": "Branch summary",
};

const ROW_LABELS: Record<string, string> = {
  ...SYSTEM_PROMPT_SEGMENT_LABEL_KEYS,
  ...MESSAGE_ROW_LABELS,
};

export interface ContextRowLabel {
  text: string;
  mono: boolean;
}

export function contextRowLabel(id: string, t: (key: string) => string): ContextRowLabel {
  if (id.startsWith("agents:")) return { text: id.slice("agents:".length), mono: true };
  if (id.startsWith("tool:")) return { text: id.slice("tool:".length), mono: true };
  return { text: t(ROW_LABELS[id] ?? id), mono: false };
}
