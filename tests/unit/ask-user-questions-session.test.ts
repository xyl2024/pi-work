import { describe, expect, it } from "vitest";
import {
  ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
  ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
  buildAskUserQuestionsAnswerEntryData,
  buildAskUserQuestionsRequestEntryData,
  reduceAskUserQuestions,
  resolveAskUserQuestionsCard,
} from "@/lib/shared/ask-user-questions-session";
import type {
  AskUserQuestion,
  AskUserQuestionAnswer,
} from "@/lib/shared/ask-user-questions-tool-types";

const question = (text: string): AskUserQuestion => ({
  question: text,
  header: "Location",
  multiSelect: false,
  required: true,
  options: [
    { label: "src", description: "Next to the source." },
    { label: "tests", description: "In the test tree." },
  ],
});

const answer: AskUserQuestionAnswer = {
  questionIndex: 0,
  selectedLabels: ["src"],
  otherText: null,
};

const request = (toolCallId: string, questions: AskUserQuestion[], timestamp = 1) => ({
  customType: ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
  data: buildAskUserQuestionsRequestEntryData(toolCallId, questions, timestamp),
});

const answerEntry = (toolCallId: string, answers: AskUserQuestionAnswer[], timestamp = 2) => ({
  customType: ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
  data: buildAskUserQuestionsAnswerEntryData(toolCallId, answers, timestamp),
});

describe("会话条目归约成提问卡片", () => {
  it("没有提问条目就没有卡片", () => {
    expect(reduceAskUserQuestions([]).size).toBe(0);
  });

  it("请求条目建一张待答卡", () => {
    const cards = reduceAskUserQuestions([request("call-1", [question("Where?")])]);

    expect(cards.size).toBe(1);
    expect(cards.get("call-1")).toEqual({
      toolCallId: "call-1",
      questions: [question("Where?")],
      timestamp: 1,
      answer: null,
    });
  });

  it("结算条目给卡片补上答案", () => {
    const cards = reduceAskUserQuestions([
      request("call-1", [question("Where?")]),
      answerEntry("call-1", [answer]),
    ]);

    expect(cards.size).toBe(1);
    expect(cards.get("call-1")?.answer).toEqual([answer]);
  });

  it("先后两批提问是两张各带答案的卡", () => {
    const cards = reduceAskUserQuestions([
      request("call-1", [question("First?")], 1),
      answerEntry("call-1", [answer], 2),
      request("call-2", [question("Second?")], 3),
    ]);

    expect([...cards.keys()]).toEqual(["call-1", "call-2"]);
    expect(cards.get("call-1")?.answer).toEqual([answer]);
    expect(cards.get("call-2")?.answer).toBeNull();
  });

  it("同一 toolCallId 的重复请求条目只留一张卡", () => {
    const cards = reduceAskUserQuestions([
      request("call-1", [question("Where?")], 1),
      request("call-1", [question("Where?")], 2),
    ]);

    expect(cards.size).toBe(1);
  });

  it("没有请求条目的结算条目不成卡片", () => {
    expect(reduceAskUserQuestions([answerEntry("ghost", [answer])]).size).toBe(0);
  });

  it("坏条目被跳过，不影响后面的卡片", () => {
    const cards = reduceAskUserQuestions([
      { customType: ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE, data: { toolCallId: "broken" } },
      { customType: "some_other_entry", data: { anything: true } },
      request("call-1", [question("Where?")]),
    ]);

    expect([...cards.keys()]).toEqual(["call-1"]);
  });
});

describe("卡片状态 = 历史归约 + 乐观答案", () => {
  const toolQuestions = [question("From the tool call")];
  const history = new Map(
    reduceAskUserQuestions([request("call-1", [question("From the history")])]),
  );

  it("历史卡未答时用乐观答案（刚提交、还没重载）", () => {
    const card = resolveAskUserQuestionsCard(
      "call-1",
      toolQuestions,
      history,
      new Map([["call-1", [answer]]]),
    );

    expect(card.questions).toEqual([question("From the history")]);
    expect(card.answer).toEqual([answer]);
  });

  it("历史卡已答时以历史答案为准（重载后显示当时答案）", () => {
    const answered = new Map(
      reduceAskUserQuestions([
        request("call-1", [question("From the history")]),
        answerEntry("call-1", [answer]),
      ]),
    );
    const optimistic = new Map<string, AskUserQuestionAnswer[]>([
      ["call-1", [{ questionIndex: 0, selectedLabels: ["tests"], otherText: null }]],
    ]);

    const card = resolveAskUserQuestionsCard("call-1", toolQuestions, answered, optimistic);

    expect(card.answer).toEqual([answer]);
  });

  it("历史里还没有这张卡时，卡片用工具入参的问题并保持待答", () => {
    const card = resolveAskUserQuestionsCard("call-9", toolQuestions, history, new Map());

    expect(card.questions).toEqual(toolQuestions);
    expect(card.answer).toBeNull();
  });
});
