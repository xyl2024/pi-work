import type {
  AgentMessage,
  AssistantMessage,
  ChangeMarker,
  CompactionPoint,
  SystemPromptChange,
  ToolCallContent,
  ToolResultMessage,
} from "./types";
import type { ModelRetry } from "./model-retry";
import { DIVIDER_ORDER } from "./chat-anchor-order";

export function isVisibleChatMessage(message: AgentMessage): boolean {
  return message.role === "user" || message.role === "assistant";
}

export interface ChatTimelineInput {
  messages: AgentMessage[];
  entryIds: string[];
  entryTimestamps: (number | undefined)[];
}

export interface ChatTimeline {
  readonly visibleMessages: readonly AgentMessage[];
  readonly visibleCount: number;
  readonly persistedMessageCount: number;
  readonly toolCallVisibleIndices: ReadonlyMap<string, number>;
  visibleIndexOfSession(sessionIndex: number): number;
  sessionIndexOfVisible(visibleIndex: number): number | null;
  visibleIndexOfEntry(entryId: string): number | null;
}

export function buildChatTimeline(input: ChatTimelineInput): ChatTimeline {
  const { messages } = input;
  const visibleMessages: AgentMessage[] = [];
  const sessionIndices: number[] = [];
  const visibleOffsets: number[] = [];
  const toolCallVisibleIndices = new Map<string, number>();

  for (let sessionIndex = 0; sessionIndex < messages.length; sessionIndex++) {
    visibleOffsets.push(visibleMessages.length);
    const message = messages[sessionIndex];
    if (!isVisibleChatMessage(message)) continue;
    if (message.role === "assistant") {
      for (const block of (message as AssistantMessage).content ?? []) {
        if (block.type === "toolCall") {
          toolCallVisibleIndices.set((block as ToolCallContent).toolCallId, visibleMessages.length);
        }
      }
    }
    sessionIndices.push(sessionIndex);
    visibleMessages.push(message);
  }
  visibleOffsets.push(visibleMessages.length);

  return {
    visibleMessages,
    visibleCount: visibleMessages.length,
    persistedMessageCount: input.entryIds.length,
    toolCallVisibleIndices,
    visibleIndexOfSession(sessionIndex) {
      const clamped = Math.max(0, Math.min(sessionIndex, messages.length));
      return visibleOffsets[clamped];
    },
    sessionIndexOfVisible(visibleIndex) {
      if (visibleIndex < 0 || visibleIndex >= sessionIndices.length) return null;
      return sessionIndices[visibleIndex];
    },
    visibleIndexOfEntry(entryId) {
      const sessionIndex = input.entryIds.indexOf(entryId);
      if (sessionIndex === -1) return null;
      const clamped = Math.min(sessionIndex, messages.length);
      return visibleOffsets[clamped];
    },
  };
}

export function branchAnchorEntryId(
  messages: readonly AgentMessage[],
  entryIds: readonly string[],
  index: number,
): string | null {
  if (messages[index]?.role !== "user") return null;
  for (let i = Math.min(index, entryIds.length) - 1; i >= 0; i--) {
    const entryId = entryIds[i];
    if (entryId) return entryId;
  }
  return null;
}

export type ChatTimelineDivider =
  | { kind: "compaction"; point: CompactionPoint }
  | { kind: "change"; marker: ChangeMarker }
  | { kind: "system_prompt"; change: SystemPromptChange }
  | { kind: "model_retry"; retry: ModelRetry };

export interface TimelineDividerInput {
  timeline: ChatTimeline;
  entryIds: readonly string[];
  compactionPoints?: readonly CompactionPoint[];
  changeMarkers?: readonly ChangeMarker[];
  systemPromptChanges?: readonly SystemPromptChange[];
  modelRetries?: readonly ModelRetry[];
}

export interface TimelineDividers {
  beforeVisible: ReadonlyMap<number, readonly ChatTimelineDivider[]>;
  beforeEntryId: ReadonlyMap<string, readonly ChatTimelineDivider[]>;
  trailingCompactionPoints: readonly CompactionPoint[];
  trailingChangeMarkers: readonly ChangeMarker[];
  trailingSystemPromptChanges: readonly SystemPromptChange[];
  trailingModelRetries: readonly ModelRetry[];
}

type DividerPlacement = "unanchored" | "unrendered" | "placed";

type ChangeAnchor = { kind: "trailing" } | { kind: "visible"; index: number };

function changeAnchorKey(markerKind: ChangeMarker["kind"], anchor: ChangeAnchor): string {
  return anchor.kind === "trailing" ? `${markerKind}:trailing` : `${markerKind}:visible:${anchor.index}`;
}

export function buildTimelineDividers(input: TimelineDividerInput): TimelineDividers {
  const renderedEntryIds = new Set(input.entryIds);
  const beforeVisible = new Map<number, ChatTimelineDivider[]>();
  const beforeEntryId = new Map<string, ChatTimelineDivider[]>();
  const trailingCompactionPoints: CompactionPoint[] = [];
  const trailingChangeMarkers: ChangeMarker[] = [];
  const trailingSystemPromptChanges: SystemPromptChange[] = [];
  const trailingModelRetries: ModelRetry[] = [];

  const entryIdAtVisibleIndex = (visibleIndex: number): string | null => {
    const sessionIndex = input.timeline.sessionIndexOfVisible(visibleIndex);
    if (sessionIndex === null) return null;
    return input.entryIds[sessionIndex] ?? null;
  };

  const placeBeforeVisible = (visibleIndex: number, divider: ChatTimelineDivider) => {
    let dividers = beforeVisible.get(visibleIndex);
    if (!dividers) {
      dividers = [];
      beforeVisible.set(visibleIndex, dividers);
    }
    dividers.push(divider);
    const targetEntryId = entryIdAtVisibleIndex(visibleIndex);
    if (targetEntryId) beforeEntryId.set(targetEntryId, dividers);
  };

  const place = (entryId: string | undefined, divider: ChatTimelineDivider): DividerPlacement => {
    if (!entryId) return "unanchored";
    if (!renderedEntryIds.has(entryId)) return "unrendered";
    const visibleIndex = input.timeline.visibleIndexOfEntry(entryId);
    if (visibleIndex === null) return "unrendered";
    const targetEntryId = entryIdAtVisibleIndex(visibleIndex);
    if (!targetEntryId) return "unanchored";
    placeBeforeVisible(visibleIndex, divider);
    return "placed";
  };

  const firstVisibleUserIndex = input.timeline.visibleMessages.findIndex((message) => message.role === "user");
  const pendingVisibleIndex = input.timeline.visibleIndexOfSession(input.timeline.persistedMessageCount);
  const hasPendingMessages = pendingVisibleIndex < input.timeline.visibleCount;

  const placeOrPending = (entryId: string | undefined, divider: ChatTimelineDivider): DividerPlacement => {
    if (!entryId && hasPendingMessages) {
      placeBeforeVisible(pendingVisibleIndex, divider);
      return "placed";
    }
    return place(entryId, divider);
  };

  for (const point of input.compactionPoints ?? []) {
    if (placeOrPending(point.beforeMessageEntryId, { kind: "compaction", point }) === "unanchored") {
      trailingCompactionPoints.push(point);
    }
  }

  const retainedMarkers: { marker: ChangeMarker; anchor: ChangeAnchor }[] = [];
  if (firstVisibleUserIndex !== -1) {
    const seenAnchors = new Set<string>();
    const changeMarkers = input.changeMarkers ?? [];
    for (let index = changeMarkers.length - 1; index >= 0; index--) {
      const marker = changeMarkers[index];
      let anchor: ChangeAnchor;
      if (!marker.beforeMessageEntryId) {
        if (hasPendingMessages) {
          if (pendingVisibleIndex <= firstVisibleUserIndex) continue;
          anchor = { kind: "visible", index: pendingVisibleIndex };
        } else {
          anchor = { kind: "trailing" };
        }
      } else {
        const visibleIndex = input.timeline.visibleIndexOfEntry(marker.beforeMessageEntryId);
        if (visibleIndex === null || visibleIndex <= firstVisibleUserIndex) continue;
        anchor = { kind: "visible", index: visibleIndex };
      }
      const anchorKey = changeAnchorKey(marker.kind, anchor);
      if (seenAnchors.has(anchorKey)) continue;
      seenAnchors.add(anchorKey);
      retainedMarkers.push({ marker, anchor });
    }
    retainedMarkers.reverse();
  }

  for (const { marker, anchor } of retainedMarkers) {
    if (!marker.beforeMessageEntryId && anchor.kind === "visible") {
      placeBeforeVisible(anchor.index, { kind: "change", marker });
    } else if (place(marker.beforeMessageEntryId, { kind: "change", marker }) === "unanchored") {
      trailingChangeMarkers.push(marker);
    }
  }

  for (const change of input.systemPromptChanges ?? []) {
    if (placeOrPending(change.beforeMessageEntryId, { kind: "system_prompt", change }) === "unanchored") {
      trailingSystemPromptChanges.push(change);
    }
  }

  for (const retry of input.modelRetries ?? []) {
    if (placeOrPending(retry.beforeMessageEntryId, { kind: "model_retry", retry }) === "unanchored") {
      trailingModelRetries.push(retry);
    }
  }

  for (const dividers of beforeVisible.values()) {
    dividers.sort((a, b) => DIVIDER_ORDER[a.kind] - DIVIDER_ORDER[b.kind]);
  }

  return {
    beforeVisible,
    beforeEntryId,
    trailingCompactionPoints,
    trailingChangeMarkers,
    trailingSystemPromptChanges,
    trailingModelRetries,
  };
}

export type ChatTimelineStructuralDivider = Exclude<
  ChatTimelineDivider,
  { kind: "system_prompt" } | { kind: "model_retry" }
>;

export function partitionTimelineDividers(dividers: readonly ChatTimelineDivider[] | undefined): {
  structural: readonly ChatTimelineStructuralDivider[];
  records: readonly SystemPromptChange[];
  retries: readonly ModelRetry[];
} {
  const structural: ChatTimelineStructuralDivider[] = [];
  const records: SystemPromptChange[] = [];
  const retries: ModelRetry[] = [];
  for (const divider of dividers ?? []) {
    if (divider.kind === "system_prompt") records.push(divider.change);
    else if (divider.kind === "model_retry") retries.push(divider.retry);
    else structural.push(divider);
  }
  return { structural, records, retries };
}

export function systemPromptRecordsByVisible(
  dividers: TimelineDividers,
): ReadonlyMap<number, readonly SystemPromptChange[]> {
  const map = new Map<number, readonly SystemPromptChange[]>();
  for (const [visibleIndex, items] of dividers.beforeVisible) {
    const { records } = partitionTimelineDividers(items);
    if (records.length > 0) map.set(visibleIndex, records);
  }
  return map;
}

export function modelRetryRecordsByVisible(dividers: TimelineDividers): ReadonlyMap<number, readonly ModelRetry[]> {
  const map = new Map<number, readonly ModelRetry[]>();
  for (const [visibleIndex, items] of dividers.beforeVisible) {
    const { retries } = partitionTimelineDividers(items);
    if (retries.length > 0) map.set(visibleIndex, retries);
  }
  return map;
}

export function systemPromptRecordsInSessionRange(
  messages: readonly AgentMessage[],
  timeline: ChatTimeline,
  recordsByVisible: ReadonlyMap<number, readonly SystemPromptChange[]>,
  startSessionIndex: number,
  endSessionIndex: number,
): readonly SystemPromptChange[] {
  const records: SystemPromptChange[] = [];
  for (let index = Math.max(0, startSessionIndex); index < endSessionIndex; index++) {
    const message = messages[index];
    if (!message || !isVisibleChatMessage(message)) continue;
    const visibleIndex = timeline.visibleIndexOfSession(index);
    const matched = recordsByVisible.get(visibleIndex);
    if (matched) records.push(...matched);
  }
  return records;
}

export type SearchJumpDecision = { kind: "skip" } | { kind: "jump"; entryId: string; visibleIndex: number };

export function decideSearchJump(timeline: ChatTimeline, pendingEntryId: string | null): SearchJumpDecision {
  if (!pendingEntryId) return { kind: "skip" };
  const visibleIndex = timeline.visibleIndexOfEntry(pendingEntryId);
  if (visibleIndex === null) return { kind: "skip" };
  return { kind: "jump", entryId: pendingEntryId, visibleIndex };
}

export function indexToolResults(messages: readonly AgentMessage[]): Map<string, ToolResultMessage> {
  const map = new Map<string, ToolResultMessage>();
  for (const message of messages) {
    if (message.role === "toolResult") map.set(message.toolCallId, message);
  }
  return map;
}
