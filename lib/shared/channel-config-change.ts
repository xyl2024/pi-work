import type { ChannelExecutionConfig } from "./channel-execution-config";
import type { ToolSelection } from "./types";

export type ChannelConfigChangeField = "workspace" | "model" | "thinkingLevel" | "toolNames";

export type ChannelConfigChange =
  | { field: "workspace"; before: string | null; after: string | null }
  | { field: "model"; before: string | null; after: string | null }
  | { field: "thinkingLevel"; before: string | null; after: string | null }
  | { field: "toolNames"; before: ToolSelection; after: ToolSelection };

export type ChannelConfigTranslate = (key: string, params?: Record<string, string | number>) => string;

const FIELD_LABEL_KEY: Record<ChannelConfigChangeField, string> = {
  workspace: "channels.configWorkspace",
  model: "Model",
  thinkingLevel: "Thinking level",
  toolNames: "Tool set",
};

function modelRef(provider: string | null, modelId: string | null): string | null {
  return provider && modelId ? `${provider}/${modelId}` : null;
}

function sameTools(a: ToolSelection, b: ToolSelection): boolean {
  if (a === "all" || b === "all") return a === b;
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

export function channelExecutionChanges(
  before: ChannelExecutionConfig,
  after: ChannelExecutionConfig,
): ChannelConfigChange[] {
  const changes: ChannelConfigChange[] = [];
  if (before.workspaceId !== after.workspaceId) {
    changes.push({ field: "workspace", before: before.workspaceId, after: after.workspaceId });
  }
  const beforeModel = modelRef(before.modelProvider, before.modelId);
  const afterModel = modelRef(after.modelProvider, after.modelId);
  if (beforeModel !== afterModel) changes.push({ field: "model", before: beforeModel, after: afterModel });
  if (before.thinkingLevel !== after.thinkingLevel) {
    changes.push({ field: "thinkingLevel", before: before.thinkingLevel, after: after.thinkingLevel });
  }
  if (!sameTools(before.toolNames, after.toolNames)) {
    changes.push({ field: "toolNames", before: before.toolNames, after: after.toolNames });
  }
  return changes;
}

export function encodeChannelConfigChange(changes: readonly ChannelConfigChange[]): string {
  return JSON.stringify(changes);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function isToolValue(value: unknown): boolean {
  if (value === "all") return true;
  return Array.isArray(value) && value.every((name) => typeof name === "string");
}

function isChannelConfigChange(value: unknown): value is ChannelConfigChange {
  if (!isRecord(value)) return false;
  switch (value.field) {
    case "workspace":
    case "model":
    case "thinkingLevel":
      return isOptionalString(value.before) && isOptionalString(value.after);
    case "toolNames":
      return isToolValue(value.before) && isToolValue(value.after);
    default:
      return false;
  }
}

export function parseChannelConfigChange(raw: string): ChannelConfigChange[] | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  return parsed.every(isChannelConfigChange) ? (parsed as ChannelConfigChange[]) : null;
}

function toolsText(selection: ToolSelection, t: ChannelConfigTranslate): string {
  return selection === "all" ? t("All tools") : `[${selection.join(", ")}]`;
}

function changeText(change: ChannelConfigChange, t: ChannelConfigTranslate): string {
  const missing = t("channels.configFollowDefault");
  switch (change.field) {
    case "workspace":
      return `${change.before ?? t("channels.notSet")} → ${change.after ?? t("channels.notSet")}`;
    case "model":
    case "thinkingLevel":
      return `${change.before ?? missing} → ${change.after ?? missing}`;
    case "toolNames":
      return `${toolsText(change.before, t)} → ${toolsText(change.after, t)}`;
  }
}

export function formatChannelConfigChange(change: ChannelConfigChange, t: ChannelConfigTranslate): string {
  return t("channels.configChangeLine", {
    field: t(FIELD_LABEL_KEY[change.field]),
    change: changeText(change, t),
  });
}

export function formatChannelConfigChangeDetail(raw: string, t: ChannelConfigTranslate): string {
  const changes = parseChannelConfigChange(raw);
  if (!changes) return raw;
  return changes.map((change) => formatChannelConfigChange(change, t)).join(t("channels.configChangeSeparator"));
}
