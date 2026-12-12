export type ChatCornerControlId = "jobs" | "subagents" | "collapseAll" | "scroll";

export type ChatCornerScrollHint = "toBottom" | "toTop" | "none";

export interface ChatCornerControlInput {
  runningJobCount: number;
  subagentCount: number;
  collapseAllEnabled: boolean;
  scrollHint: ChatCornerScrollHint;
}

const CONTROL_ORDER: readonly ChatCornerControlId[] = ["jobs", "subagents", "collapseAll", "scroll"];

export function visibleChatCornerControls(input: ChatCornerControlInput): ChatCornerControlId[] {
  const visible: Record<ChatCornerControlId, boolean> = {
    jobs: input.runningJobCount > 0,
    subagents: input.subagentCount > 0,
    collapseAll: input.collapseAllEnabled,
    scroll: input.scrollHint !== "none",
  };
  return CONTROL_ORDER.filter((id) => visible[id]);
}

export function resolveChatCornerScrollHint(state: { atTop: boolean; showToBottom: boolean }): ChatCornerScrollHint {
  if (state.atTop) return "none";
  return state.showToBottom ? "toBottom" : "toTop";
}
