import { buildChatTimeline, type ChatTimelineInput } from "./chat-timeline";
import { extractMessageImages, extractMessageText, stripUserMessagePrefix } from "./message-content";

export const USER_MESSAGE_MINIMAP_MIN_ITEMS = 2;
export const USER_MESSAGE_MINIMAP_PREVIEW_LIMIT = 80;

export type UserMessageMinimapPreview =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "image"; readonly turn: number }
  | { readonly kind: "empty"; readonly turn: number };

export interface UserMessageMinimapItem {
  readonly id: string;
  readonly visibleIndex: number;
  readonly preview: UserMessageMinimapPreview;
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

function summarizePreview(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= USER_MESSAGE_MINIMAP_PREVIEW_LIMIT) return collapsed;
  return `${collapsed.slice(0, USER_MESSAGE_MINIMAP_PREVIEW_LIMIT).trimEnd()}…`;
}

export function projectUserMessageMinimapItems(input: ChatTimelineInput): UserMessageMinimapItem[] {
  const timeline = buildChatTimeline(input);
  const items: UserMessageMinimapItem[] = [];
  for (let visibleIndex = 0; visibleIndex < timeline.visibleMessages.length; visibleIndex++) {
    const message = timeline.visibleMessages[visibleIndex];
    if (message.role !== "user") continue;
    const entryId = input.entryIds[timeline.sessionIndexOfVisible(visibleIndex) ?? -1] || `visible-${visibleIndex}`;
    const text = summarizePreview(stripUserMessagePrefix(extractMessageText(message)));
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

export type UserMessageMinimapJump = "highlight" | "jump";

export interface UserMessageMinimapJumpInput {
  readonly items: readonly UserMessageMinimapItem[];
  readonly item: UserMessageMinimapItem;
  readonly following: boolean;
  readonly atLanding: boolean;
}

export function decideUserMessageMinimapJump(input: UserMessageMinimapJumpInput): UserMessageMinimapJump {
  if (input.atLanding) return "highlight";
  if (!input.following) return "jump";
  const latest = input.items[input.items.length - 1];
  return latest !== undefined && latest.id === input.item.id ? "highlight" : "jump";
}
