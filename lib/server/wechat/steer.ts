const STEER_COMMAND = /^\/steer(?:\s+([\s\S]*))?$/i;

export const STEER_ABORT_REASON = "steer";

export function parseSteerCommand(text: string): string | null {
  const match = STEER_COMMAND.exec(text.trim());
  if (!match) return null;
  return (match[1] ?? "").trim();
}

interface ActiveTurn {
  abort: () => void;
}

const activeTurns = new Map<string, ActiveTurn>();

export function bindActiveTurn(channelId: string, abort: () => void): () => void {
  const entry: ActiveTurn = { abort };
  activeTurns.set(channelId, entry);
  return () => {
    if (activeTurns.get(channelId) === entry) activeTurns.delete(channelId);
  };
}

export function interruptActiveTurn(channelId: string): boolean {
  const entry = activeTurns.get(channelId);
  if (!entry) return false;
  entry.abort();
  return true;
}
