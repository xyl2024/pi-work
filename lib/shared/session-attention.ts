export type SessionAttention = "question";

export function sessionAttentionById(questionSessionIds: Iterable<string>): Map<string, SessionAttention> {
  const attention = new Map<string, SessionAttention>();
  for (const sessionId of questionSessionIds) attention.set(sessionId, "question");
  return attention;
}
