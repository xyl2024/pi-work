import type { ChatTimeline } from "./chat-timeline";
import { extractMessageImages, extractMessageText, stripUserMessagePrefix } from "./message-content";
import { parseSkillBlocks, parseSkillCommands } from "./skill-block";

export const USER_MESSAGE_MINIMAP_MIN_ITEMS = 2;
export const USER_MESSAGE_MINIMAP_PREVIEW_LIMIT = 80;
export const USER_MESSAGE_MINIMAP_READING_LINE_PX = 96;
export const USER_MESSAGE_MINIMAP_READING_LINE_RATIO = 0.25;
export const USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX = 1;

export type UserMessageMinimapPreview =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "image"; readonly turn: number }
  | { readonly kind: "empty"; readonly turn: number };

export interface UserMessageMinimapItem {
  readonly id: string;
  readonly visibleIndex: number;
  readonly preview: UserMessageMinimapPreview;
}

export interface UserMessageMinimapRow {
  readonly visibleIndex: number;
  readonly top: number;
  readonly bottom: number;
}

export interface UserMessageMinimapReading {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly following: boolean;
  readonly rows: readonly UserMessageMinimapRow[];
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

function summarizePreview(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= USER_MESSAGE_MINIMAP_PREVIEW_LIMIT) return collapsed;
  return `${collapsed.slice(0, USER_MESSAGE_MINIMAP_PREVIEW_LIMIT).trimEnd()}…`;
}

function summarizeUserMessageText(text: string): string {
  const content = stripUserMessagePrefix(text).trimStart();
  const blocks = parseSkillBlocks(content);
  const commands = blocks ? null : parseSkillCommands(content);
  const names = blocks?.skills.map((skill) => skill.name) ?? commands?.names ?? [];
  if (names.length === 0) return summarizePreview(content);
  const labels = names.map((name) => `skill:${name}`).join(" ");
  const rest = blocks?.userMessage ?? commands?.userMessage;
  return summarizePreview(rest ? `${labels} ${rest}` : labels);
}

export function projectUserMessageMinimapItems(
  timeline: ChatTimeline,
  entryIds: readonly string[],
): UserMessageMinimapItem[] {
  const items: UserMessageMinimapItem[] = [];
  for (let visibleIndex = 0; visibleIndex < timeline.visibleMessages.length; visibleIndex++) {
    const message = timeline.visibleMessages[visibleIndex];
    if (message.role !== "user") continue;
    const entryId = entryIds[timeline.sessionIndexOfVisible(visibleIndex) ?? -1] || `visible-${visibleIndex}`;
    const text = summarizeUserMessageText(extractMessageText(message));
    const turn = items.length + 1;
    const preview: UserMessageMinimapPreview = text
      ? { kind: "text", text }
      : extractMessageImages(message).length > 0
        ? { kind: "image", turn }
        : { kind: "empty", turn };
    items.push({ id: entryId, visibleIndex, preview });
  }
  return items;
}

export function formatUserMessageMinimapPreview(preview: UserMessageMinimapPreview, t: Translate): string {
  if (preview.kind === "text") return preview.text;
  if (preview.kind === "image") return t("Image message {turn}", { turn: preview.turn });
  return t("User message {turn}", { turn: preview.turn });
}

export interface UserMessageMinimapOverflowInput {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
}

export interface UserMessageMinimapOverflow {
  readonly overflowing: boolean;
  readonly showTopFade: boolean;
  readonly showBottomFade: boolean;
}

export function resolveUserMessageMinimapOverflow(input: UserMessageMinimapOverflowInput): UserMessageMinimapOverflow {
  const maxScroll = Math.max(0, input.scrollHeight - input.clientHeight);
  const overflowing = maxScroll > USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX;
  return {
    overflowing,
    showTopFade: overflowing && input.scrollTop > USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX,
    showBottomFade: overflowing && input.scrollTop < maxScroll - USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX,
  };
}

export interface UserMessageMinimapCenterInput {
  readonly itemTop: number;
  readonly itemHeight: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
}

export function userMessageMinimapCenteredScrollTop(input: UserMessageMinimapCenterInput): number {
  const maxScroll = Math.max(0, input.scrollHeight - input.clientHeight);
  const centered = input.itemTop + input.itemHeight / 2 - input.clientHeight / 2;
  return Math.max(0, Math.min(maxScroll, centered));
}

export function userMessageMinimapReadingLine(clientHeight: number, scrollTop: number): number {
  const offset = Math.max(
    0,
    Math.min(USER_MESSAGE_MINIMAP_READING_LINE_PX, clientHeight * USER_MESSAGE_MINIMAP_READING_LINE_RATIO),
  );
  return scrollTop + offset;
}

function estimateRowTop(
  item: UserMessageMinimapItem,
  rendered: ReadonlyMap<number, UserMessageMinimapRow>,
  rows: readonly UserMessageMinimapRow[],
): number {
  const row = rendered.get(item.visibleIndex);
  if (row) return row.top;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (item.visibleIndex < first.visibleIndex) return first.top - (first.visibleIndex - item.visibleIndex);
  if (item.visibleIndex > last.visibleIndex) return last.bottom + (item.visibleIndex - last.visibleIndex);
  let previous = first;
  for (const candidate of rows) {
    if (candidate.visibleIndex > item.visibleIndex) {
      return candidate.top - (candidate.visibleIndex - item.visibleIndex);
    }
    previous = candidate;
  }
  return previous.bottom + (item.visibleIndex - previous.visibleIndex);
}

export function resolveActiveUserMessageMinimapItem(
  items: readonly UserMessageMinimapItem[],
  reading: UserMessageMinimapReading,
): UserMessageMinimapItem | null {
  if (items.length === 0) return null;
  if (reading.following) return items[items.length - 1];
  if (reading.rows.length === 0) return null;
  const rows = [...reading.rows].sort((left, right) => left.visibleIndex - right.visibleIndex);
  const rendered = new Map(rows.map((row) => [row.visibleIndex, row]));
  const line = userMessageMinimapReadingLine(reading.clientHeight, reading.scrollTop);
  let current: UserMessageMinimapItem | null = null;
  for (const item of items) {
    if (estimateRowTop(item, rendered, rows) > line) break;
    current = item;
  }
  return current ?? items[0] ?? null;
}
