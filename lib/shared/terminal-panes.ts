export type TerminalPanePhase = "connecting" | "ready" | "error" | "closed";

export interface TerminalPaneOwner {
  panes: string[];
  sessionIds: Record<string, string>;
}

export function panesInPhase(
  tabs: readonly TerminalPaneOwner[],
  phases: Readonly<Record<string, TerminalPanePhase>>,
  phase: TerminalPanePhase,
): Set<string> {
  const keys = new Set<string>();
  for (const tab of tabs) {
    for (const pane of tab.panes) {
      if ((phases[pane] ?? "connecting") === phase) keys.add(pane);
    }
  }
  return keys;
}

export function prunePanes<T extends TerminalPaneOwner>(tabs: T[], removed: ReadonlySet<string>): T[] {
  if (removed.size === 0) return tabs;
  let changed = false;
  const next: T[] = [];
  for (const tab of tabs) {
    const alive = tab.panes.filter((pane) => !removed.has(pane));
    if (alive.length === tab.panes.length) {
      next.push(tab);
      continue;
    }
    changed = true;
    if (alive.length === 0) continue;
    const sessionIds: Record<string, string> = {};
    for (const pane of alive) {
      if (tab.sessionIds[pane]) sessionIds[pane] = tab.sessionIds[pane];
    }
    next.push({ ...tab, panes: alive, sessionIds });
  }
  return changed ? next : tabs;
}

export function hasLivePane(
  tabs: readonly TerminalPaneOwner[],
  phases: Readonly<Record<string, TerminalPanePhase>>,
): boolean {
  for (const tab of tabs) {
    for (const pane of tab.panes) {
      if ((phases[pane] ?? "connecting") !== "error") return true;
    }
  }
  return false;
}
