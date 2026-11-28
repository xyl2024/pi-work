import type { PanelViewKind } from "@/lib/shared/panelTabs";

let openRef: ((kind: PanelViewKind) => void) | null = null;

export function setPanelViewOpener(open: ((kind: PanelViewKind) => void) | null) {
  openRef = open;
}

export function openPanelView(kind: PanelViewKind) {
  openRef?.(kind);
}
