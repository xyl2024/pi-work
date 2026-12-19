import type { SystemPromptSegmentChange, SystemPromptSegmentChangeStatus } from "./system-prompt-segments";

export const SYSTEM_PROMPT_CHANGE_ENTRY_TYPE = "system_prompt_change";

export type SystemPromptChangeChannel = "default" | "prefix" | "override";

export interface SystemPromptChangeEntryData {
  version: 1;
  initial: boolean;
  channel: SystemPromptChangeChannel;
  segments: SystemPromptSegmentChange[];
  systemPrompt?: string;
  batchTexts?: Record<string, string>;
}

const CHANGE_STATUSES: readonly SystemPromptSegmentChangeStatus[] = ["added", "updated", "removed"];

export function isSystemPromptChangeChannel(value: unknown): value is SystemPromptChangeChannel {
  return value === "default" || value === "prefix" || value === "override";
}

function isSystemPromptSegmentChange(value: unknown): value is SystemPromptSegmentChange {
  if (typeof value !== "object" || value === null) return false;
  const segment = value as Record<string, unknown>;
  return (
    typeof segment.id === "string" &&
    (segment.labelKey === undefined || typeof segment.labelKey === "string") &&
    (segment.label === undefined || typeof segment.label === "string") &&
    (typeof segment.labelKey === "string" || typeof segment.label === "string") &&
    typeof segment.mono === "boolean" &&
    (segment.injection === undefined || typeof segment.injection === "boolean") &&
    CHANGE_STATUSES.includes(segment.status as SystemPromptSegmentChangeStatus)
  );
}

export function isSystemPromptChangeEntryData(value: unknown): value is SystemPromptChangeEntryData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    data.version === 1 &&
    typeof data.initial === "boolean" &&
    isSystemPromptChangeChannel(data.channel) &&
    (data.systemPrompt === undefined || typeof data.systemPrompt === "string") &&
    (data.batchTexts === undefined ||
      (typeof data.batchTexts === "object" &&
        data.batchTexts !== null &&
        !Array.isArray(data.batchTexts) &&
        Object.values(data.batchTexts).every((value) => typeof value === "string"))) &&
    Array.isArray(data.segments) &&
    data.segments.every(isSystemPromptSegmentChange)
  );
}

export function buildSystemPromptChangeEntryData(
  channel: SystemPromptChangeChannel,
  initial: boolean,
  segments: readonly SystemPromptSegmentChange[],
  systemPrompt: string,
  batchTexts?: Record<string, string>,
): SystemPromptChangeEntryData {
  return {
    version: 1,
    initial,
    channel,
    segments: segments.map((segment) => ({ ...segment })),
    systemPrompt,
    ...(batchTexts ? { batchTexts: { ...batchTexts } } : {}),
  };
}
