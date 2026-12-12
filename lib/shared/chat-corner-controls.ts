export type ChatCornerControlId = "jobs" | "subagents" | "collapseAll" | "scrollToTop" | "scrollToBottom";

export const CHAT_CORNER_CONTROL_METRICS = {
  sizePx: 28,
  badgeMinWidthPx: 15,
  badgeHeightPx: 15,
  badgeOffsetPx: -5,
  badgeFontSizePx: 9,
  badgeRingPx: 2,
  badgeMaxCount: 99,
} as const;

export interface ChatCornerScrollTargets {
  toTop: boolean;
  toBottom: boolean;
}

export interface ChatCornerControlInput {
  runningJobCount: number;
  subagentCount: number;
  collapseAllEnabled: boolean;
  scrollTargets: ChatCornerScrollTargets;
}

const CONTROL_ORDER: readonly ChatCornerControlId[] = [
  "jobs",
  "subagents",
  "collapseAll",
  "scrollToTop",
  "scrollToBottom",
];

export function visibleChatCornerControls(input: ChatCornerControlInput): ChatCornerControlId[] {
  const visible: Record<ChatCornerControlId, boolean> = {
    jobs: input.runningJobCount > 0,
    subagents: input.subagentCount > 0,
    collapseAll: input.collapseAllEnabled,
    scrollToTop: input.scrollTargets.toTop,
    scrollToBottom: input.scrollTargets.toBottom,
  };
  return CONTROL_ORDER.filter((id) => visible[id]);
}

export function resolveChatCornerScrollTargets(state: {
  atTop: boolean;
  showToBottom: boolean;
  canScroll: boolean;
}): ChatCornerScrollTargets {
  if (!state.canScroll) return { toTop: false, toBottom: false };
  return { toTop: !state.atTop, toBottom: state.atTop || state.showToBottom };
}
