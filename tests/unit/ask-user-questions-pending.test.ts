import { describe, expect, it } from "vitest";
import {
  NO_PENDING_ASK_USER_QUESTIONS,
  pendingAskUserQuestionSessionIds,
  pendingQuestionToolCallIds,
  withPendingAskUserQuestion,
  withSessionPendingAskUserQuestions,
  withoutPendingAskUserQuestion,
  withoutSessionPendingAskUserQuestions,
  type PendingAskUserQuestions,
} from "@/lib/shared/ask-user-questions-pending";
import type { AskUserQuestionsCardState } from "@/lib/shared/ask-user-questions-session";

function pending(entries: [string, string][]): PendingAskUserQuestions {
  return new Map(entries);
}

function card(toolCallId: string, answered: boolean, askedAt = 1): AskUserQuestionsCardState {
  return {
    toolCallId,
    questions: [],
    timestamp: askedAt,
    answer: answered ? [{ questionIndex: 0, selectedLabels: ["src"], otherText: null }] : null,
  };
}

describe("待答集合只记工具调用与所属会话", () => {
  it("新提问进来多一条，同一工具调用不会重复", () => {
    const first = withPendingAskUserQuestion(NO_PENDING_ASK_USER_QUESTIONS, "call-1", "s1");
    const again = withPendingAskUserQuestion(first, "call-1", "s1");

    expect([...first.entries()]).toEqual([["call-1", "s1"]]);
    expect(again).toBe(first);
  });

  it("同一会话的两批提问并存", () => {
    const map = withPendingAskUserQuestion(
      withPendingAskUserQuestion(NO_PENDING_ASK_USER_QUESTIONS, "call-1", "s1"),
      "call-2",
      "s1",
    );

    expect([...map.keys()]).toEqual(["call-1", "call-2"]);
  });

  it("答掉一批只清掉那一条", () => {
    const both = pending([
      ["call-1", "s1"],
      ["call-2", "s1"],
    ]);

    const left = withoutPendingAskUserQuestion(both, "call-1");

    expect([...left.keys()]).toEqual(["call-2"]);
  });

  it("清掉不存在的工具调用时原样返回", () => {
    const map = pending([["call-1", "s1"]]);

    expect(withoutPendingAskUserQuestion(map, "ghost")).toBe(map);
  });

  it("历史归约的待答集合替换掉该会话的旧条目", () => {
    const before = pending([
      ["call-1", "s1"],
      ["call-9", "s2"],
    ]);

    const after = withSessionPendingAskUserQuestions(before, "s1", ["call-2"]);

    expect([...after.entries()]).toEqual([
      ["call-9", "s2"],
      ["call-2", "s1"],
    ]);
  });

  it("内容相同的会话替换不改引用", () => {
    const before = pending([
      ["call-1", "s1"],
      ["call-2", "s2"],
    ]);

    expect(withSessionPendingAskUserQuestions(before, "s1", ["call-1"])).toBe(before);
  });

  it("只有未答且还是会话尾巴的卡片进待答集合", () => {
    expect(pendingQuestionToolCallIds([card("call-1", false, 200)], 100)).toEqual(["call-1"]);
    expect(pendingQuestionToolCallIds([card("call-1", false, 100)], 200)).toEqual([]);
    expect(pendingQuestionToolCallIds([card("call-1", false, 100)], null)).toEqual(["call-1"]);
    expect(pendingQuestionToolCallIds([card("call-1", true, 200)], 100)).toEqual([]);
  });

  it("新用户消息进来后本会话的待答全消", () => {
    const before = pending([
      ["call-1", "s1"],
      ["call-2", "s1"],
      ["call-9", "s2"],
    ]);

    expect([...withoutSessionPendingAskUserQuestions(before, "s1")]).toEqual([["call-9", "s2"]]);
    expect(withoutSessionPendingAskUserQuestions(before, "s3")).toBe(before);
  });

  it("待答会话去重后给侧栏用", () => {
    const map = pending([
      ["call-1", "s1"],
      ["call-2", "s1"],
      ["call-3", "s2"],
    ]);

    expect([...pendingAskUserQuestionSessionIds(map)].sort()).toEqual(["s1", "s2"]);
  });

  it("没有待答时是空集合", () => {
    expect(pendingAskUserQuestionSessionIds(NO_PENDING_ASK_USER_QUESTIONS).size).toBe(0);
  });
});
