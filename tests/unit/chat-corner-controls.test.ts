import { describe, expect, it } from "vitest";

import {
  resolveChatCornerScrollHint,
  visibleChatCornerControls,
  type ChatCornerControlInput,
} from "@/lib/shared/chat-corner-controls";

function input(overrides: Partial<ChatCornerControlInput> = {}): ChatCornerControlInput {
  return { runningJobCount: 0, subagentCount: 0, collapseAllEnabled: false, scrollHint: "none", ...overrides };
}

describe("visibleChatCornerControls", () => {
  it("shows nothing when there is nothing to act on", () => {
    expect(visibleChatCornerControls(input())).toEqual([]);
  });

  it("orders the controls jobs, subagents, collapseAll, scroll", () => {
    const controls = visibleChatCornerControls(
      input({ runningJobCount: 2, subagentCount: 1, collapseAllEnabled: true, scrollHint: "toBottom" }),
    );

    expect(controls).toEqual(["jobs", "subagents", "collapseAll", "scroll"]);
  });

  it("drops the jobs control while no job is running", () => {
    expect(visibleChatCornerControls(input({ subagentCount: 1 }))).toEqual(["subagents"]);
  });

  it("drops the subagents control while no subagent is listed", () => {
    expect(visibleChatCornerControls(input({ runningJobCount: 1 }))).toEqual(["jobs"]);
  });

  it("drops the collapse control when there is nothing to collapse", () => {
    expect(visibleChatCornerControls(input({ scrollHint: "toTop" }))).toEqual(["scroll"]);
  });

  it("drops the scroll control when the transcript needs no scrolling", () => {
    expect(visibleChatCornerControls(input({ collapseAllEnabled: true }))).toEqual(["collapseAll"]);
  });
});

describe("resolveChatCornerScrollHint", () => {
  it("offers no scroll control at the top of the transcript", () => {
    expect(resolveChatCornerScrollHint({ atTop: true, showToBottom: true })).toBe("none");
  });

  it("points down once the reader scrolls up", () => {
    expect(resolveChatCornerScrollHint({ atTop: false, showToBottom: true })).toBe("toBottom");
  });

  it("points up while the reader sits at the bottom", () => {
    expect(resolveChatCornerScrollHint({ atTop: false, showToBottom: false })).toBe("toTop");
  });
});
