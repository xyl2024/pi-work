import { mergeActiveToolNames } from "../shared/tool-selection";
import type { ToolSelection } from "../shared/types";
import type { AgentSessionLike } from "./pi-types";

interface TranscriptLoadoutState {
  _pendingToolNames?: unknown;
  _restoreToolsFromTranscript?: (modifiers?: string[]) => void;
}

function privateStateOf(session: AgentSessionLike): TranscriptLoadoutState {
  return session as unknown as TranscriptLoadoutState;
}

function pendingNamesOf(session: AgentSessionLike): string[] {
  const pending = privateStateOf(session)._pendingToolNames;
  if (!(pending instanceof Set)) return [];
  return [...pending].filter((name): name is string => typeof name === "string");
}

function isRegisteredTool(session: AgentSessionLike, name: string): boolean {
  return session.getAllTools().some((tool) => tool.name === name);
}

function restoreUnknownPendingNames(session: AgentSessionLike, names: readonly string[]): void {
  const pending = privateStateOf(session)._pendingToolNames;
  if (!(pending instanceof Set)) return;
  for (const name of names) {
    if (!isRegisteredTool(session, name)) pending.add(name);
  }
}

export function restoreTranscriptToolLoadout(session: AgentSessionLike): void {
  const restore = privateStateOf(session)._restoreToolsFromTranscript;
  if (typeof restore === "function") restore.call(session);
}

export function applySessionToolSelection(
  session: AgentSessionLike,
  selection: ToolSelection,
  options: { allowedToolNames?: readonly string[] } = {},
): void {
  const pendingBefore = pendingNamesOf(session);
  const allowed = options.allowedToolNames ? new Set(options.allowedToolNames) : null;
  const active = session.getActiveToolNames();
  const merged = mergeActiveToolNames(
    selection,
    session.getAllTools(),
    allowed ? active.filter((name) => allowed.has(name)) : active,
  );
  session.setActiveToolsByName(allowed ? merged.filter((name) => allowed.has(name)) : merged);
  restoreUnknownPendingNames(session, pendingBefore);
}
