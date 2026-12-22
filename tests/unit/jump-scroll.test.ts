// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { jumpScrollToRow } from "@/lib/client/jump-scroll";

function rowAt(top: number): HTMLDivElement {
  const row = document.createElement("div");
  row.getBoundingClientRect = () => ({ top }) as DOMRect;
  document.body.append(row);
  return row;
}

function scroller(): HTMLDivElement {
  const container = document.createElement("div");
  container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  container.scrollTop = 0;
  container.scrollTo = (() => {}) as typeof container.scrollTo;
  return container;
}

describe("jumpScrollToRow", () => {
  it("smooth scrolls the container to the row landing offset", () => {
    const container = scroller();
    const calls: ScrollToOptions[] = [];
    container.scrollTo = ((options: ScrollToOptions) => calls.push(options)) as typeof container.scrollTo;

    expect(jumpScrollToRow(rowAt(1000), container)).toBe(true);
    expect(calls).toEqual([{ top: 980, behavior: "smooth" }]);
  });

  it("refuses to scroll without a connected row", () => {
    const container = scroller();

    expect(jumpScrollToRow(document.createElement("div"), container)).toBe(false);
  });
});
