"use client";

import { createContext, useContext } from "react";

export interface AskUserQuestionsRuntime {
  sessionId: string | null;
  agentRunning: boolean;
}

const DEFAULT_RUNTIME: AskUserQuestionsRuntime = { sessionId: null, agentRunning: false };

const AskUserQuestionsRuntimeContext = createContext<AskUserQuestionsRuntime>(DEFAULT_RUNTIME);

export const AskUserQuestionsRuntimeProvider = AskUserQuestionsRuntimeContext.Provider;

export function useAskUserQuestionsRuntime(): AskUserQuestionsRuntime {
  return useContext(AskUserQuestionsRuntimeContext);
}
