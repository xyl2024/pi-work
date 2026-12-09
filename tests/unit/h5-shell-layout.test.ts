import { describe, expect, it } from "vitest";

import { defaultH5Config } from "@/lib/shared/h5-config";
import { deriveH5Surface, type H5Surface } from "@/lib/shared/h5-surface";
import {
  H5_NARROW_MAX_WIDTH,
  H5_NARROW_MEDIA,
  deriveH5ShellConfig,
  h5ActionEnabled,
  h5ShellHasRegion,
  h5ShellSidebarInitiallyOpen,
} from "@/lib/shared/h5-shell-layout";
import { SHELL_DESKTOP_LAYOUT, SHELL_NARROW_MAX_WIDTH, regionSpec } from "@/lib/shared/shell-layout";

function surface(overrides: Partial<H5Surface> = {}): H5Surface {
  return { ...deriveH5Surface(defaultH5Config()), ...overrides };
}

describe("h5 shell layout", () => {
  it("assembles the same shell as the desktop with the terminal left out", () => {
    const config = deriveH5ShellConfig(surface());

    expect(config.layout.regions.map((region) => region.id)).toEqual([
      "sidebar",
      "chat",
      "mainView",
      "rightPanel",
      "statusBar",
      "rightBar",
    ]);
    expect(h5ShellHasRegion(config, "terminal")).toBe(false);
    expect(config.layout.sizes).toEqual(SHELL_DESKTOP_LAYOUT.sizes);
    expect(config.layout.narrowMediaQuery).toBe(SHELL_DESKTOP_LAYOUT.narrowMediaQuery);
  });

  it("overlays the right panel on a narrow screen without touching the desktop layout", () => {
    const config = deriveH5ShellConfig(surface());

    expect(regionSpec(config.layout, "rightPanel")?.collapse).toBe("overlay");
    expect(regionSpec(SHELL_DESKTOP_LAYOUT, "rightPanel")?.collapse).toBe("inline");
    for (const id of ["chat", "mainView"] as const) {
      expect(regionSpec(config.layout, id)).toEqual(regionSpec(SHELL_DESKTOP_LAYOUT, id));
    }
  });

  it("keeps the desktop order whatever order the surface lists its regions in", () => {
    const config = deriveH5ShellConfig(
      surface({ regions: ["statusBar", "conversation", "sidebar"] }),
    );

    expect(config.layout.regions.map((region) => region.id)).toEqual(["sidebar", "chat", "statusBar"]);
  });

  it("carries the sidebar scope and the session dials through untouched", () => {
    const config = deriveH5ShellConfig(surface());

    expect(config.sidebar).toEqual({
      sessionScope: "cwd",
      sources: ["web", "h5"],
      canCreateSession: true,
      canRenameSession: true,
      canDeleteSession: false,
    });
    expect(config.session).toEqual({
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      allowedModels: null,
      thinkingLevel: null,
    });
  });

  it("offers only machine, git and usage on the status bar, in that order", () => {
    expect(deriveH5ShellConfig(surface()).statusBarItems).toEqual(["machine", "git", "usage"]);
    expect(
      deriveH5ShellConfig(surface({ statusBarItems: ["usage", "machine"] })).statusBarItems,
    ).toEqual(["machine", "usage"]);
  });

  it("turns every composer action off", () => {
    const config = deriveH5ShellConfig(surface());

    expect(h5ActionEnabled(config, "attachFiles")).toBe(false);
    expect(h5ActionEnabled(config, "voiceInput")).toBe(false);
    expect(h5ActionEnabled(config, "slashMenu")).toBe(false);
    expect(h5ActionEnabled(config, "dragDrop")).toBe(false);
    expect(h5ActionEnabled(config, "terminal")).toBe(false);
    expect(h5ActionEnabled(config, "settings")).toBe(false);
  });

  it("keeps its own 640px narrow criterion instead of the shell's 768px one", () => {
    expect(H5_NARROW_MAX_WIDTH).toBe(640);
    expect(H5_NARROW_MEDIA).toBe("(max-width: 640px)");
    expect(SHELL_NARROW_MAX_WIDTH).toBe(768);
  });

  it("opens the sidebar at width but keeps it out of the way on a narrow screen", () => {
    const config = deriveH5ShellConfig(surface());

    expect(h5ShellSidebarInitiallyOpen(config, false)).toBe(true);
    expect(h5ShellSidebarInitiallyOpen(config, true)).toBe(false);
  });
});
