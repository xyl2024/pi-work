import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";

import {
  ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
  ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
  buildAskUserQuestionsAnswerEntryData,
  buildAskUserQuestionsRequestEntryData,
} from "@/lib/shared/ask-user-questions-session";
import { buildSessionContext } from "@/lib/server/sessions/reader";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const question: AskUserQuestion = {
  question: "Where should the new file go?",
  header: "Location",
  multiSelect: false,
  required: true,
  options: [
    { label: "src", description: "Next to the source." },
    { label: "tests", description: "In the test tree." },
  ],
};

const answer = { questionIndex: 0, selectedLabels: ["src"], otherText: null };

function newSession(): SessionManager {
  const root = mkdtempSync(path.join(tmpdir(), "pi-work-askq-read-"));
  created.push(root);
  const sm = SessionManager.create(root, root);
  sm.appendMessage({ role: "user", content: [{ type: "text", text: "开始" }], timestamp: 1700000000000 });
  return sm;
}

function reopen(sm: SessionManager): SessionManager {
  return SessionManager.open(sm.getSessionFile() as string);
}

function readContext(sm: SessionManager) {
  return buildSessionContext(sm.getEntries() as never, sm.getLeafId());
}

describe("提问条目读取回环", () => {
  it("没有提问条目时不带卡片", () => {
    expect(readContext(newSession()).askUserQuestions).toEqual([]);
  });

  it("请求条目在重载后仍读成待答卡", () => {
    const sm = newSession();
    sm.appendCustomEntry(
      ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
      buildAskUserQuestionsRequestEntryData("call-1", [question], 1700000001000),
    );

    const context = readContext(reopen(sm));

    expect(context.askUserQuestions).toEqual([
      { toolCallId: "call-1", questions: [question], timestamp: 1700000001000, answer: null },
    ]);
  });

  it("结算条目在重载后读成已答卡，答案保留当时所选", () => {
    const sm = newSession();
    sm.appendCustomEntry(
      ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
      buildAskUserQuestionsRequestEntryData("call-1", [question], 1700000001000),
    );
    sm.appendCustomEntry(
      ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
      buildAskUserQuestionsAnswerEntryData("call-1", [answer], 1700000002000),
    );

    const context = readContext(reopen(sm));

    expect(context.askUserQuestions).toHaveLength(1);
    expect(context.askUserQuestions?.[0].answer).toEqual([answer]);
  });

  it("两批提问各自成为一张卡", () => {
    const sm = newSession();
    sm.appendCustomEntry(
      ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
      buildAskUserQuestionsRequestEntryData("call-1", [question], 1700000001000),
    );
    sm.appendCustomEntry(
      ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
      buildAskUserQuestionsAnswerEntryData("call-1", [answer], 1700000002000),
    );
    sm.appendCustomEntry(
      ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
      buildAskUserQuestionsRequestEntryData("call-2", [{ ...question, question: "And now?" }], 1700000003000),
    );

    const cards = readContext(reopen(sm)).askUserQuestions ?? [];

    expect(cards.map((card) => [card.toolCallId, card.answer !== null])).toEqual([
      ["call-1", true],
      ["call-2", false],
    ]);
  });
});
