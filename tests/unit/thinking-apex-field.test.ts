import { describe, expect, it } from "vitest";
import {
  apexFlashColor,
  arrivalGlow,
  arrivalPhase,
  arrivalRise,
  buildFieldPalette,
  fieldBlockRadius,
  flashAt,
  flowAt,
  hexChannels,
  solveField,
  type Channels,
} from "@/components/chat/thinkingApexField";

describe("thinking apex field", () => {
  it("solves a pixel grid inside the groove", () => {
    const grid = solveField(504, 2);
    expect(grid.blocks.length).toBeGreaterThan(0);
    expect(grid.blocks[0].size).toBeGreaterThanOrEqual(3);
    expect(fieldBlockRadius(grid)).toBeGreaterThan(0);
    expect(
      grid.blocks.every(
        (block) =>
          block.x >= 0 &&
          block.y >= 0 &&
          block.x + block.size <= grid.widthDev &&
          block.y + block.size <= grid.heightDev,
      ),
    ).toBe(true);
    expect(grid.blocks.some((block) => block.fade === 0)).toBe(true);
    expect(grid.blocks.some((block) => block.fade === 1)).toBe(true);
  });

  it("keeps the twinkle and stream shares inside their envelopes", () => {
    const grid = solveField(504, 2);
    for (const block of grid.blocks) {
      for (const t of [0, 0.35, 0.9, 1.45, 2.7, 4.1]) {
        expect(flashAt(block, t)).toBeGreaterThanOrEqual(0);
        expect(flashAt(block, t)).toBeLessThanOrEqual(1);
        expect(flowAt(block, t)).toBeGreaterThanOrEqual(0);
        expect(flowAt(block, t)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("rises into the field and glows once per arrival", () => {
    expect(arrivalRise(0)).toBe(0);
    expect(arrivalRise(1)).toBe(1);
    expect(arrivalPhase(0.5, 0.2)).toBeCloseTo(2);
    expect(arrivalGlow(0)).toBe(0);
    expect(arrivalGlow(0.5)).toBeGreaterThan(0);
    expect(arrivalGlow(1)).toBe(0);
  });

  it("lights the accent toward white for the flash tone", () => {
    const accent: Channels = [185, 28, 28];
    expect(hexChannels("#b91c1c")).toEqual(accent);
    const flash = apexFlashColor("#b91c1c");
    expect(flash).toMatch(/^#[0-9a-f]{6}$/);
    const palette = buildFieldPalette(accent, hexChannels(flash) ?? accent);
    expect(palette).toHaveLength(256);
    expect(palette[0]).toBe("rgb(185 28 28)");
    expect(palette[255]).not.toBe(palette[0]);
  });
});
