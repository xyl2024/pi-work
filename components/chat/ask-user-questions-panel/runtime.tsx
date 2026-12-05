"use client";

import { createContext, useContext } from "react";
import type { AskUserQuestionsCardState } from "@/lib/shared/ask-user-questions-session";
import type { AskUserQuestionAnswer } from "@/lib/shared/ask-user-questions-tool-types";

export interface AskUserQuestionsRuntime {
  sessionId: string | null;
  cardsEnabled: boolean;
  agentRunning: boolean;
  cards: ReadonlyMap<string, AskUserQuestionsCardState>;
  optimisticAnswers: ReadonlyMap<string, AskUserQuestionAnswer[]>;
  submit: (toolCallId: string, answers: AskUserQuestionAnswer[]) => Promise<void>;
}

const DEFAULT_RUNTIME: AskUserQuestionsRuntime = {
  sessionId: null,
  cardsEnabled: true,
  agentRunning: false,
  cards: new Map(),
  optimisticAnswers: new Map(),
  submit: async () => {
    throw new Error("Ask user questions is unavailable in this view");
  },
};

const AskUserQuestionsRuntimeContext = createContext<AskUserQuestionsRuntime>(DEFAULT_RUNTIME);

export const AskUserQuestionsRuntimeProvider = AskUserQuestionsRuntimeContext.Provider;

export function useAskUserQuestionsRuntime(): AskUserQuestionsRuntime {
  return useContext(AskUserQuestionsRuntimeContext);
}
