import { describe, expect, it } from "vitest";
import { formatTurnElapsed } from "@/lib/shared/turn-elapsed";

describe("formatTurnElapsed", () => {
  it("shows seconds only under a minute", () => {
    expect(formatTurnElapsed(0)).toBe("0s");
    expect(formatTurnElapsed(8_400)).toBe("8s");
    expect(formatTurnElapsed(59_999)).toBe("59s");
  });

  it("shows minutes and seconds past a minute", () => {
    expect(formatTurnElapsed(60_000)).toBe("1min 0s");
    expect(formatTurnElapsed(125_000)).toBe("2min 5s");
    expect(formatTurnElapsed(3_599_000)).toBe("59min 59s");
  });

  it("shows hours, minutes and seconds past an hour", () => {
    expect(formatTurnElapsed(3_600_000)).toBe("1h 0min 0s");
    expect(formatTurnElapsed(7_323_000)).toBe("2h 2min 3s");
  });

  it("never shows negative time", () => {
    expect(formatTurnElapsed(-5_000)).toBe("0s");
  });
});
