import type { SystemPromptChangeChannel, SystemPromptChangeEntryData } from "./system-prompt-change";
import { systemPromptSegmentLabel, type SystemPromptSegmentChange } from "./system-prompt-segments";
import type { SystemPromptChange } from "./types";

export interface SystemPromptBatch {
  id: string;
  entryId: string;
  channel: SystemPromptChangeChannel;
  initial: boolean;
  segment: SystemPromptSegmentChange;
  text?: string;
  beforeMessageEntryId?: string;
}

export interface LiveSystemPromptBatch {
  batch: SystemPromptBatch;
  beforeMessageIndex: number;
}

const BATCH_LABEL_KEYS: Record<string, string> = {
  base: "Initialize",
  prefix: "Prefix",
  role: "Role",
  "available-tools": "Load tools",
  guidelines: "Load guidelines",
  "pi-docs": "Load Pi docs",
  "append-system": "APPEND_SYSTEM.md",
  append: "Append",
  sandbox: "Sandbox",
  "visual-replies": "Interface cards",
  "session-tools": "Session tools",
  memory: "Memory",
  skills: "Load skills",
  cwd: "Working directory",
  override: "Override",
};

export function systemPromptBatchLabel(segment: SystemPromptSegmentChange, t: (key: string) => string): string {
  if (segment.injection) return systemPromptSegmentLabel(segment, t);
  if (segment.id.startsWith("agents:")) {
    const path = segment.id.slice("agents:".length);
    const file = path.split(/[\\/]/).pop() || path;
    return t("Load {file}").replace("{file}", file);
  }
  const key = BATCH_LABEL_KEYS[segment.id];
  if (key) return t(key);
  return systemPromptSegmentLabel(segment, t);
}

export function systemPromptBatchTitle(batch: SystemPromptBatch, t: (key: string) => string): string {
  const label = systemPromptBatchLabel(batch.segment, t);
  const key =
    batch.segment.status === "updated"
      ? "Update system prompt {label}"
      : batch.segment.status === "removed"
        ? "Remove system prompt {label}"
        : "Inject system prompt {label}";
  return t(key).replace("{label}", label);
}

function batchTextOf(data: SystemPromptChangeEntryData, segment: SystemPromptSegmentChange): string | undefined {
  const saved = data.batchTexts?.[segment.id];
  if (saved !== undefined) return saved;
  return segment.status === "removed" ? undefined : data.systemPrompt;
}

export function systemPromptBatchesFromChange(change: SystemPromptChange): SystemPromptBatch[] {
  return change.data.segments.map((segment) => ({
    id: `${change.entryId}:${segment.id}`,
    entryId: change.entryId,
    channel: change.data.channel,
    initial: change.data.initial,
    segment,
    ...(batchTextOf(change.data, segment) !== undefined ? { text: batchTextOf(change.data, segment) } : {}),
    ...(change.beforeMessageEntryId ? { beforeMessageEntryId: change.beforeMessageEntryId } : {}),
  }));
}
