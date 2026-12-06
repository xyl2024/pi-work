const steeringSessions = new Map<string, number>();

export function beginSteerAbort(sessionId: string): () => void {
  steeringSessions.set(sessionId, (steeringSessions.get(sessionId) ?? 0) + 1);
  return () => {
    const remaining = (steeringSessions.get(sessionId) ?? 0) - 1;
    if (remaining > 0) {
      steeringSessions.set(sessionId, remaining);
      return;
    }
    steeringSessions.delete(sessionId);
  };
}

export function isSteerAbort(sessionId: string): boolean {
  return steeringSessions.has(sessionId);
}
