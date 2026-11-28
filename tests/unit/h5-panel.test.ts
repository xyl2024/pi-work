import { describe, expect, it } from "vitest";
import {
  h5PanelAccess,
  h5PanelOpenable,
  h5RightBarConfig,
} from "@/lib/shared/h5-panel";
import { PANEL_TAB_SPEC_BY_KIND } from "@/lib/shared/panelTabs";
import type { H5PanelKind } from "@/lib/shared/h5-surface";
import { isRightBarButtonVisible } from "@/lib/shared/right-bar";

describe("h5 panel access", () => {
  it("gives the git diff the only right edge button", () => {
    expect(h5PanelAccess(["file", "gitDiff"]).buttonIds).toEqual(["gitDiff"]);
  });

  it("hides every panel button when the surface allows no panel kind", () => {
    const config = h5RightBarConfig(h5PanelAccess([]));

    for (const id of Object.keys(PANEL_TAB_SPEC_BY_KIND)) {
      expect(isRightBarButtonVisible(config, id)).toBe(false);
    }
  });

  it("shows only the buttons of the allowed kinds", () => {
    const config = h5RightBarConfig(h5PanelAccess(["gitDiff"]));

    expect(isRightBarButtonVisible(config, "gitDiff")).toBe(true);
    expect(isRightBarButtonVisible(config, "context")).toBe(false);
    expect(isRightBarButtonVisible(config, "translate")).toBe(false);
    expect(isRightBarButtonVisible(config, "llmAudit")).toBe(false);
    expect(isRightBarButtonVisible(config, "conversationTree")).toBe(false);
  });

  it("keeps the allowed buttons in surface order", () => {
    expect(h5RightBarConfig(h5PanelAccess(["gitDiff"])).order).toEqual(["gitDiff"]);
  });

  it("opens only the panel kinds the surface lists", () => {
    expect(h5PanelOpenable(["file", "gitDiff"], "file")).toBe(true);
    expect(h5PanelOpenable(["file", "gitDiff"], "gitDiff")).toBe(true);
    expect(h5PanelOpenable(["file"], "gitDiff")).toBe(false);
    expect(h5PanelOpenable(["gitDiff"], "file")).toBe(false);
  });

  it("refuses panel kinds outside the h5 whitelist even when the surface lists them", () => {
    const wider = ["file", "gitDiff", "context"] as unknown as H5PanelKind[];

    expect(h5PanelOpenable(wider, "context")).toBe(false);
    expect(h5PanelOpenable(wider, "llmAudit")).toBe(false);
    expect(h5PanelAccess(wider).buttonIds).toEqual(["gitDiff"]);
  });
});
