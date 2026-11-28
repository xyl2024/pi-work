import { describe, expect, it } from "vitest";
import { fitStartEllipsis } from "@/lib/client/summary-ellipsis";

const measure = (value: string) => value.length * 10;

describe("fitStartEllipsis", () => {
  it("keeps the full text when it fits", () => {
    expect(fitStartEllipsis("/repo/a.ts", 200, measure)).toBe("/repo/a.ts");
    expect(fitStartEllipsis("/repo/a.ts", 100, measure)).toBe("/repo/a.ts");
  });

  it("drops the left side and keeps an ellipsis when it overflows", () => {
    expect(fitStartEllipsis("/very/long/path/to/a.ts", 100, measure)).toBe("…h/to/a.ts");
  });

  it("returns only the ellipsis when nothing fits", () => {
    expect(fitStartEllipsis("/repo/a.ts", 5, measure)).toBe("…");
    expect(fitStartEllipsis("/repo/a.ts", 0, measure)).toBe("/repo/a.ts");
  });
});
