// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isAtJumpLanding, jumpScrollToRow } from "@/lib/client/jump-scroll";

function rowAt(top: number): HTMLDivElement {
  const row = document.createElement("div");
  row.getBoundingClientRect = () => ({ top }) as DOMRect;
  document.body.append(row);
  return row;
}

function scroller(scrollTop: number, scrollHeight = 4000, clientHeight = 600): HTMLDivElement {
  const container = document.createElement("div");
  container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  Object.defineProperty(container, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(container, "clientHeight", { configurable: true, get: () => clientHeight });
  container.scrollTop = scrollTop;
  container.scrollTo = (() => {}) as typeof container.scrollTo;
  return container;
}

describe("isAtJumpLanding", () => {
  it("is true when the row already sits at the landing offset", () => {
    const container = scroller(1080);

    expect(isAtJumpLanding(rowAt(20), container)).toBe(true);
  });

  it("is true within the landing tolerance", () => {
    const container = scroller(1080);

    expect(isAtJumpLanding(rowAt(24), container)).toBe(true);
  });

  it("is false when the row sits below the landing offset", () => {
    const container = scroller(400);

    expect(isAtJumpLanding(rowAt(320), container)).toBe(false);
  });

  it("is false when the row sits above the landing offset", () => {
    const container = scroller(400);

    expect(isAtJumpLanding(rowAt(6), container)).toBe(false);
  });

  it("clamps the landing offset to the bottom of the scroll range", () => {
    const container = scroller(3400);

    expect(isAtJumpLanding(rowAt(5000), container)).toBe(true);
  });

  it("clamps the landing offset to the top of the scroll range", () => {
    const container = scroller(0);

    expect(isAtJumpLanding(rowAt(-40), container)).toBe(true);
  });

  it("is false without a rendered row", () => {
    expect(isAtJumpLanding(null, scroller(1080))).toBe(false);
  });
});

describe("jumpScrollToRow", () => {
  it("smooth scrolls the container to the row landing offset", () => {
    const container = scroller(0);
    const calls: ScrollToOptions[] = [];
    container.scrollTo = ((options: ScrollToOptions) => calls.push(options)) as typeof container.scrollTo;

    expect(jumpScrollToRow(rowAt(1000), container)).toBe(true);
    expect(calls).toEqual([{ top: 980, behavior: "smooth" }]);
  });

  it("refuses to scroll without a connected row", () => {
    const container = scroller(0);

    expect(jumpScrollToRow(document.createElement("div"), container)).toBe(false);
  });
});
