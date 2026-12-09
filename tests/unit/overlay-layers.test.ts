import { describe, expect, it } from "vitest";
import {
  OVERLAY_LAYERS,
  resolveTopOverlay,
  type OverlayLayerId,
} from "@/lib/shared/overlay-layers";

function open(...layers: OverlayLayerId[]) {
  return {
    palette: layers.includes("palette"),
    settings: layers.includes("settings"),
    cwdPicker: layers.includes("cwdPicker"),
    panelOverlay: layers.includes("panelOverlay"),
    sidebarDrawer: layers.includes("sidebarDrawer"),
    mainView: layers.includes("mainView"),
  };
}

describe("overlay layer order", () => {
  it("ranks the layers from the command palette down to the main view", () => {
    expect(OVERLAY_LAYERS).toEqual([
      "palette",
      "settings",
      "cwdPicker",
      "panelOverlay",
      "sidebarDrawer",
      "mainView",
    ]);
  });
});

describe("resolveTopOverlay", () => {
  it("hands back nothing to close while every layer is closed", () => {
    expect(resolveTopOverlay(open())).toBe(null);
  });

  it("hands back the single open layer", () => {
    for (const layer of OVERLAY_LAYERS) {
      expect(resolveTopOverlay(open(layer))).toBe(layer);
    }
  });

  it("closes the higher layer first when several are open", () => {
    expect(resolveTopOverlay(open("mainView", "sidebarDrawer"))).toBe("sidebarDrawer");
    expect(resolveTopOverlay(open("sidebarDrawer", "panelOverlay"))).toBe("panelOverlay");
    expect(resolveTopOverlay(open("panelOverlay", "cwdPicker"))).toBe("cwdPicker");
    expect(resolveTopOverlay(open("cwdPicker", "settings"))).toBe("settings");
    expect(resolveTopOverlay(open("settings", "palette"))).toBe("palette");
    expect(resolveTopOverlay(open(...OVERLAY_LAYERS))).toBe("palette");
  });
});

describe("resolveTopOverlay scope", () => {
  it("keeps the drawer and the panel overlay out of the wide layout", () => {
    expect(resolveTopOverlay(open("panelOverlay", "sidebarDrawer"), "wide")).toBe(null);
    expect(resolveTopOverlay(open("panelOverlay", "sidebarDrawer", "mainView"), "wide")).toBe(
      "mainView",
    );
    expect(resolveTopOverlay(open("sidebarDrawer", "settings"), "wide")).toBe("settings");
  });

  it("treats the drawer and the panel overlay as layers in the narrow layout", () => {
    expect(resolveTopOverlay(open("panelOverlay", "sidebarDrawer"), "narrow")).toBe("panelOverlay");
    expect(resolveTopOverlay(open("sidebarDrawer", "mainView"), "narrow")).toBe("sidebarDrawer");
  });

  it("counts the same layers in both layouts for the palette, settings, picker and main view", () => {
    for (const scope of ["narrow", "wide"] as const) {
      expect(resolveTopOverlay(open("palette"), scope)).toBe("palette");
      expect(resolveTopOverlay(open("settings"), scope)).toBe("settings");
      expect(resolveTopOverlay(open("cwdPicker"), scope)).toBe("cwdPicker");
      expect(resolveTopOverlay(open("mainView"), scope)).toBe("mainView");
    }
  });
});
