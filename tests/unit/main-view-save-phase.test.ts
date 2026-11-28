import { describe, expect, it } from "vitest";
import { selectMainViewSavePhase } from "@/lib/shared/main-view-save-phase";

const clean = { dirty: false, saving: false, saveError: null as string | null, blocked: false };

describe("selectMainViewSavePhase", () => {
  it("takes no height when nothing is happening", () => {
    expect(selectMainViewSavePhase(clean)).toBe("hidden");
  });

  it("reports an in-flight write ahead of everything else", () => {
    expect(selectMainViewSavePhase({ ...clean, saving: true })).toBe("saving");
    expect(selectMainViewSavePhase({ ...clean, saving: true, dirty: true })).toBe("saving");
    expect(selectMainViewSavePhase({ ...clean, saving: true, saveError: "network down" })).toBe("saving");
    expect(selectMainViewSavePhase({ ...clean, saving: true, blocked: true })).toBe("saving");
  });

  it("reports a failure with retry, ahead of a blocking problem", () => {
    expect(selectMainViewSavePhase({ ...clean, saveError: "network down", dirty: true })).toBe("failed");
    expect(selectMainViewSavePhase({ ...clean, saveError: "network down", blocked: true })).toBe("failed");
  });

  it("reports a blocked save, ahead of an uncommitted draft", () => {
    expect(selectMainViewSavePhase({ ...clean, blocked: true, dirty: true })).toBe("blocked");
  });

  it("reports an uncommitted draft so the caller can show it before saving", () => {
    expect(selectMainViewSavePhase({ ...clean, dirty: true })).toBe("unsaved");
  });

  it("maps the models config save bar states onto the same phases", () => {
    expect(selectMainViewSavePhase({ ...clean, saving: true })).toBe("saving");
    expect(selectMainViewSavePhase({ ...clean, saveError: "network down" })).toBe("failed");
    expect(selectMainViewSavePhase({ ...clean, blocked: true })).toBe("blocked");
    expect(selectMainViewSavePhase({ ...clean, dirty: true })).toBe("unsaved");
    expect(selectMainViewSavePhase(clean)).toBe("hidden");
  });
});
