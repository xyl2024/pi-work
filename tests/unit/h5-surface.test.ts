import { describe, expect, it } from "vitest";

import { defaultH5Config, type H5Config } from "@/lib/shared/h5-config";
import { deriveH5Surface } from "@/lib/shared/h5-surface";

function config(overrides: Partial<H5Config> = {}): H5Config {
  return { ...defaultH5Config(), ...overrides };
}

describe("h5 capability surface", () => {
  it("keeps every shell region except the terminal", () => {
    const surface = deriveH5Surface(config());

    expect(surface.regions).toEqual([
      "sidebar",
      "conversation",
      "mainView",
      "rightPanel",
      "statusBar",
      "edgeRail",
    ]);
  });

  it("scopes the sidebar to the channel cwd and to the sources a visitor may resume", () => {
    const surface = deriveH5Surface(config());

    expect(surface.sidebar).toEqual({
      sessionScope: "cwd",
      sources: ["web", "h5"],
      canCreateSession: true,
      canRenameSession: true,
      canDeleteSession: false,
    });
  });

  it("offers only the panel kinds and status bar items that belong to one cwd", () => {
    const surface = deriveH5Surface(config());

    expect(surface.panelKinds).toEqual(["file", "gitDiff"]);
    expect(surface.statusBarItems).toEqual(["machine", "git", "usage"]);
  });

  it("turns every action the channel cannot offer off", () => {
    const surface = deriveH5Surface(config());

    expect(surface.actions).toEqual({
      attachFiles: false,
      voiceInput: false,
      slashMenu: false,
      terminal: false,
      settings: false,
      dragDrop: false,
    });
  });

  it("carries the session settings the channel was configured with", () => {
    const surface = deriveH5Surface(
      config({
        sandboxPolicy: { mode: "full-access", approval: "never" },
        allowedModels: [{ provider: "anthropic", modelId: "claude" }],
        thinkingLevel: "high",
      }),
    );

    expect(surface.session).toEqual({
      sandboxPolicy: { mode: "full-access", approval: "never" },
      allowedModels: [{ provider: "anthropic", modelId: "claude" }],
      thinkingLevel: "high",
    });
  });

  it("reports an open model whitelist as open", () => {
    const surface = deriveH5Surface(config({ allowedModels: null, thinkingLevel: null }));

    expect(surface.session.allowedModels).toBeNull();
    expect(surface.session.thinkingLevel).toBeNull();
  });

  it("hands out copies so a caller cannot poison the defaults", () => {
    const first = deriveH5Surface(config());
    first.regions.length = 0;
    first.sidebar.sources.length = 0;
    first.panelKinds.length = 0;
    first.statusBarItems.length = 0;

    const second = deriveH5Surface(config());

    expect(second.regions.length).toBe(6);
    expect(second.sidebar.sources).toEqual(["web", "h5"]);
    expect(second.panelKinds).toEqual(["file", "gitDiff"]);
    expect(second.statusBarItems).toEqual(["machine", "git", "usage"]);
  });
});
