export const OVERLAY_LAYERS = [
  "palette",
  "settings",
  "cwdSettings",
  "cwdPicker",
  "panelOverlay",
  "sidebarDrawer",
  "mainView",
] as const;

export type OverlayLayerId = (typeof OVERLAY_LAYERS)[number];

export type OverlayLayerScope = "narrow" | "wide";

export type OverlayOpenState = Record<OverlayLayerId, boolean>;

export const FLOATING_ONLY_LAYERS: readonly OverlayLayerId[] = ["panelOverlay", "sidebarDrawer"];

export function overlayLayersInScope(scope: OverlayLayerScope): readonly OverlayLayerId[] {
  if (scope === "narrow") return OVERLAY_LAYERS;
  return OVERLAY_LAYERS.filter((layer) => !FLOATING_ONLY_LAYERS.includes(layer));
}

export function resolveTopOverlay(
  open: OverlayOpenState,
  scope: OverlayLayerScope = "narrow",
): OverlayLayerId | null {
  return overlayLayersInScope(scope).find((layer) => open[layer]) ?? null;
}
