import { describe, expect, it } from "vitest";
import {
  CHAT_BOTTOM_FROST_MASK_BLUR_RADIUS_PX,
  CHAT_BOTTOM_FROST_MASK_HEIGHT_PX,
  CHAT_BOTTOM_FROST_MASK_PEAK_OPACITY,
  CHAT_BOTTOM_FROST_MASK_GRADIENT_STOPS,
  CHAT_BOTTOM_FROST_MASK_SOLID_START_PX,
  getChatBottomFrostMaskGradientValue,
  getChatBottomFrostMaskStyle,
} from "@/lib/shared/chatBottomFrostMask";

describe("frost mask visual parameters", () => {
  it("peels ~110px off the bottom above the composer", () => {
    expect(CHAT_BOTTOM_FROST_MASK_HEIGHT_PX).toBe(110);
  });

  it("ends near 90% opacity so content is only faintly visible", () => {
    expect(CHAT_BOTTOM_FROST_MASK_PEAK_OPACITY).toBe(0.9);
    expect(CHAT_BOTTOM_FROST_MASK_PEAK_OPACITY).toBeGreaterThan(0);
    expect(CHAT_BOTTOM_FROST_MASK_PEAK_OPACITY).toBeLessThanOrEqual(1);
  });

  it("turns fully solid before its bottom edge so nothing ghosts against the composer", () => {
    expect(CHAT_BOTTOM_FROST_MASK_SOLID_START_PX).toBeLessThan(CHAT_BOTTOM_FROST_MASK_HEIGHT_PX);
    const last = CHAT_BOTTOM_FROST_MASK_GRADIENT_STOPS.at(-1)!;
    expect(last).toEqual({ offsetPx: CHAT_BOTTOM_FROST_MASK_HEIGHT_PX, opacity: 1 });
  });

  it("blurs gently around 8px", () => {
    expect(CHAT_BOTTOM_FROST_MASK_BLUR_RADIUS_PX).toBe(8);
  });

  it("serializes the gradient stops into a black-to-bottom linear-gradient value", () => {
    expect(getChatBottomFrostMaskGradientValue()).toBe(
      `linear-gradient(to bottom, rgba(0, 0, 0, 0) 0px, rgba(0, 0, 0, ${CHAT_BOTTOM_FROST_MASK_PEAK_OPACITY}) ${CHAT_BOTTOM_FROST_MASK_SOLID_START_PX}px, rgba(0, 0, 0, 1) ${CHAT_BOTTOM_FROST_MASK_HEIGHT_PX}px)`,
    );
  });

  it("every gradient stop starts from pure black", () => {
    const value = getChatBottomFrostMaskGradientValue();
    expect(value).toContain("rgba(0, 0, 0,");
    expect(value).toMatch(/^linear-gradient\(to bottom, .+\)$/);
  });

  it("exposes the mask style as CSS variables without per-component values", () => {
    const style = getChatBottomFrostMaskStyle();
    expect(style.height).toBe(`${CHAT_BOTTOM_FROST_MASK_HEIGHT_PX}px`);
    expect(style["--chat-frost-mask-blur-radius"]).toBe(`${CHAT_BOTTOM_FROST_MASK_BLUR_RADIUS_PX}px`);
    expect(style["--chat-frost-mask-gradient"]).toBe(getChatBottomFrostMaskGradientValue());
  });

  it("ramps from fully transparent at the top to peak opacity at the solid start and full cover at the bottom", () => {
    expect(CHAT_BOTTOM_FROST_MASK_GRADIENT_STOPS).toEqual([
      { offsetPx: 0, opacity: 0 },
      { offsetPx: CHAT_BOTTOM_FROST_MASK_SOLID_START_PX, opacity: CHAT_BOTTOM_FROST_MASK_PEAK_OPACITY },
      { offsetPx: CHAT_BOTTOM_FROST_MASK_HEIGHT_PX, opacity: 1 },
    ]);
  });
});
