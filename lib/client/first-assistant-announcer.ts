export interface FirstAssistantAnnounceInput {
  sessionId: string | null | undefined;
  messages: readonly { role: string }[];
}

export interface FirstAssistantAnnouncer {
  next(input: FirstAssistantAnnounceInput): boolean;
}

export function createFirstAssistantAnnouncer(): FirstAssistantAnnouncer {
  const announced = new Set<string>();
  return {
    next({ sessionId, messages }) {
      if (!sessionId) return false;
      if (announced.has(sessionId)) return false;
      if (!messages.some((message) => message.role === "assistant")) return false;
      announced.add(sessionId);
      return true;
    },
  };
}
