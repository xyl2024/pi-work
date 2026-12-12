export interface SessionNotifySaveInput {
  currentSessionId: string | null | undefined;
  pickedChannelId: string | null;
  savedSessionId: string | null;
}

export type SessionNotifySaveDecision = { kind: "persist"; sessionId: string; channelId: string } | { kind: "skip" };

export function decideSessionNotifySave(input: SessionNotifySaveInput): SessionNotifySaveDecision {
  if (!input.currentSessionId) return { kind: "skip" };
  if (input.pickedChannelId == null) return { kind: "skip" };
  if (input.savedSessionId === input.currentSessionId) return { kind: "skip" };
  return { kind: "persist", sessionId: input.currentSessionId, channelId: input.pickedChannelId };
}
