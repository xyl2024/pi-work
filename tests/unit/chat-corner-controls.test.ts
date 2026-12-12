import { describe, expect, it } from "vitest";

import {
  resolveChatCornerScrollTargets,
  visibleChatCornerControls,
  type ChatCornerControlInput,
} from "@/lib/shared/chat-corner-controls";

function input(overrides: Partial<ChatCornerControlInput> = {}): ChatCornerControlInput {
  return {
    runningJobCount: 0,
    subagentCount: 0,
    collapseAllEnabled: false,
    scrollTargets: { toTop: false, toBottom: false },
    ...overrides,
  };
}

describe("visibleChatCornerControls", () => {
  it("shows nothing when there is nothing to act on", () => {
    expect(visibleChatCornerControls(input())).toEqual([]);
  });

  it("orders the controls jobs, subagents, collapseAll, scrollToTop, scrollToBottom", () => {
    const controls = visibleChatCornerControls(
      input({
        runningJobCount: 2,
        subagentCount: 1,
        collapseAllEnabled: true,
        scrollTargets: { toTop: true, toBottom: true },
      }),
    );

    expect(controls).toEqual(["jobs", "subagents", "collapseAll", "scrollToTop", "scrollToBottom"]);
  });

  it("drops the jobs control while no job is running", () => {
    expect(visibleChatCornerControls(input({ subagentCount: 1 }))).toEqual(["subagents"]);
  });

  it("drops the subagents control while no subagent is listed", () => {
    expect(visibleChatCornerControls(input({ runningJobCount: 1 }))).toEqual(["jobs"]);
  });

  it("drops the collapse control when there is nothing to collapse", () => {
    expect(visibleChatCornerControls(input({ scrollTargets: { toTop: true, toBottom: false } }))).toEqual([
      "scrollToTop",
    ]);
  });

  it("drops the scroll controls when the transcript needs no scrolling", () => {
    expect(visibleChatCornerControls(input({ collapseAllEnabled: true }))).toEqual(["collapseAll"]);
  });

  it("shows both scroll controls in the middle of the transcript", () => {
    expect(visibleChatCornerControls(input({ scrollTargets: { toTop: true, toBottom: true } }))).toEqual([
      "scrollToTop",
      "scrollToBottom",
    ]);
  });
});

describe("resolveChatCornerScrollTargets", () => {
  it("offers no scroll control while the transcript fits the viewport", () => {
    expect(resolveChatCornerScrollTargets({ atTop: true, showToBottom: false, canScroll: false })).toEqual({
      toTop: false,
      toBottom: false,
    });
  });

  it("offers only the way down at the very top", () => {
    expect(resolveChatCornerScrollTargets({ atTop: true, showToBottom: true, canScroll: true })).toEqual({
      toTop: false,
      toBottom: true,
    });
    expect(resolveChatCornerScrollTargets({ atTop: true, showToBottom: false, canScroll: true })).toEqual({
      toTop: false,
      toBottom: true,
    });
  });

  it("offers both ways in the middle", () => {
    expect(resolveChatCornerScrollTargets({ atTop: false, showToBottom: true, canScroll: true })).toEqual({
      toTop: true,
      toBottom: true,
    });
  });

  it("offers only the way up at the bottom", () => {
    expect(resolveChatCornerScrollTargets({ atTop: false, showToBottom: false, canScroll: true })).toEqual({
      toTop: true,
      toBottom: false,
    });
  });
});
