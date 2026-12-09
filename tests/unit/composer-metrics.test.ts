import { describe, expect, it } from "vitest";
import { chatInputMetrics, resolveTextAreaMaxHeight } from "@/components/chat/chat-input/metrics";

const DESKTOP_CAP = chatInputMetrics.textAreaMaxHeight;

describe("resolveTextAreaMaxHeight", () => {
  it("keeps the desktop cap on a wide layout, whatever the viewport height", () => {
    for (const viewportHeight of [1200, 800, 300]) {
      expect(resolveTextAreaMaxHeight({ narrow: false, viewportHeight })).toBe(DESKTOP_CAP);
    }
  });

  it("takes three tenths of the viewport height on a narrow layout", () => {
    expect(resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 500 })).toBe(150);
    expect(resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 400 })).toBe(120);
  });

  it("never rises above the desktop cap on a narrow layout", () => {
    expect(resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 844 })).toBe(DESKTOP_CAP);
    expect(resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 2400 })).toBe(DESKTOP_CAP);
  });

  it("follows the viewport down as the keyboard takes room", () => {
    const beforeKeyboard = resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 800 });
    const withKeyboard = resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 400 });
    expect(beforeKeyboard).toBe(DESKTOP_CAP);
    expect(withKeyboard).toBeLessThan(beforeKeyboard);
    expect(withKeyboard).toBe(120);
  });

  it("rounds a fractional share to whole pixels", () => {
    expect(resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 421 })).toBe(126);
  });

  it("collapses to zero before the viewport height is known", () => {
    expect(resolveTextAreaMaxHeight({ narrow: true, viewportHeight: 0 })).toBe(0);
  });
});
