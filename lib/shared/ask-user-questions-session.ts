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

export function isAskUserQuestionAnswer(value: unknown): value is AskUserQuestionAnswer {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.questionIndex === "number" &&
    Array.isArray(a.selectedLabels) &&
    a.selectedLabels.every((label) => typeof label === "string") &&
    (a.otherText === null || typeof a.otherText === "string")
  );
}

export function isAskUserQuestion(value: unknown): value is AskUserQuestion {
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

export function readPostedQuestions(details: unknown): AskUserQuestion[] | null {
  if (typeof details !== "object" || details === null) return null;
  const value = details as { pending?: unknown; questions?: unknown };
  if (value.pending !== true) return null;
  if (!Array.isArray(value.questions) || value.questions.length === 0) return null;
  return value.questions.every(isAskUserQuestion) ? value.questions : null;
}

export interface AskUserQuestionsEntryLike {
  type?: string;
  customType?: string;
  data?: unknown;
}

export interface AskUserQuestionsCardState {
  toolCallId: string;
  questions: AskUserQuestion[];
  timestamp: number;
  answer: AskUserQuestionAnswer[] | null;
}

export function reduceAskUserQuestions(
  entries: Iterable<AskUserQuestionsEntryLike>,
): Map<string, AskUserQuestionsCardState> {
  const cards = new Map<string, AskUserQuestionsCardState>();
  for (const entry of entries) {
    if (entry.customType === ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE) {
      const data = entry.data;
      if (!isAskUserQuestionsRequestEntryData(data)) continue;
      if (cards.has(data.toolCallId)) continue;
      cards.set(data.toolCallId, {
        toolCallId: data.toolCallId,
        questions: data.questions,
        timestamp: data.timestamp,
        answer: null,
      });
      continue;
    }
    if (entry.customType === ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE) {
      const data = entry.data;
      if (!isAskUserQuestionsAnswerEntryData(data)) continue;
      const card = cards.get(data.toolCallId);
      if (!card) continue;
      cards.set(data.toolCallId, { ...card, answer: data.answers });
    }
  }
  return cards;
}

export interface AskUserQuestionsCardView {
  questions: AskUserQuestion[];
  answer: AskUserQuestionAnswer[] | null;
}

export function resolveAskUserQuestionsCard(
  toolCallId: string,
  fallbackQuestions: AskUserQuestion[],
  cards: ReadonlyMap<string, AskUserQuestionsCardState>,
  optimisticAnswers: ReadonlyMap<string, AskUserQuestionAnswer[]>,
): AskUserQuestionsCardView {
  const card = cards.get(toolCallId);
  if (!card) return { questions: fallbackQuestions, answer: optimisticAnswers.get(toolCallId) ?? null };
  return { questions: card.questions, answer: card.answer ?? optimisticAnswers.get(toolCallId) ?? null };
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
    data.questions.every(isAskUserQuestion) &&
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
    data.answers.every(isAskUserQuestionAnswer) &&
    typeof data.timestamp === "number" &&
    Number.isFinite(data.timestamp)
  );
}
