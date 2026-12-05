import type { AskUserQuestion, AskUserQuestionAnswer } from "./ask-user-questions-tool-types";

export const ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE = "pi_work_ask_user_questions";

export const ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE = "pi_work_ask_user_questions_answer";

export interface AskUserQuestionsRequestEntryData {
  toolCallId: string;
  questions: AskUserQuestion[];
  timestamp: number;
}

export interface AskUserQuestionsAnswerEntryData {
  toolCallId: string;
  answers: AskUserQuestionAnswer[];
  timestamp: number;
}

export function buildAskUserQuestionsRequestEntryData(
  toolCallId: string,
  questions: AskUserQuestion[],
  timestamp: number = Date.now(),
): AskUserQuestionsRequestEntryData {
  return { toolCallId, questions, timestamp };
}

export function buildAskUserQuestionsAnswerEntryData(
  toolCallId: string,
  answers: AskUserQuestionAnswer[],
  timestamp: number = Date.now(),
): AskUserQuestionsAnswerEntryData {
  return { toolCallId, answers, timestamp };
}

function isAnswer(value: unknown): value is AskUserQuestionAnswer {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.questionIndex === "number" &&
    Array.isArray(a.selectedLabels) &&
    a.selectedLabels.every((label) => typeof label === "string") &&
    (a.otherText === null || typeof a.otherText === "string")
  );
}

function isQuestion(value: unknown): value is AskUserQuestion {
  if (typeof value !== "object" || value === null) return false;
  const q = value as Record<string, unknown>;
  return (
    typeof q.question === "string" &&
    typeof q.header === "string" &&
    typeof q.multiSelect === "boolean" &&
    typeof q.required === "boolean" &&
    Array.isArray(q.options) &&
    q.options.every((option) => {
      if (typeof option !== "object" || option === null) return false;
      const o = option as Record<string, unknown>;
      return typeof o.label === "string" && typeof o.description === "string";
    })
  );
}

export function isAskUserQuestionsRequestEntryData(
  value: unknown,
): value is AskUserQuestionsRequestEntryData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    typeof data.toolCallId === "string" &&
    data.toolCallId !== "" &&
    Array.isArray(data.questions) &&
    data.questions.every(isQuestion) &&
    typeof data.timestamp === "number" &&
    Number.isFinite(data.timestamp)
  );
}

export function isAskUserQuestionsAnswerEntryData(
  value: unknown,
): value is AskUserQuestionsAnswerEntryData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    typeof data.toolCallId === "string" &&
    data.toolCallId !== "" &&
    Array.isArray(data.answers) &&
    data.answers.every(isAnswer) &&
    typeof data.timestamp === "number" &&
    Number.isFinite(data.timestamp)
  );
}
