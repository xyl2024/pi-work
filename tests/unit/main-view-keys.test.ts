import { describe, expect, it } from "vitest";
import { mainViewListKeyAction } from "@/lib/shared/main-view-keys";

describe("mainViewListKeyAction", () => {
  it("moves the selection down on ArrowDown", () => {
    expect(mainViewListKeyAction("ArrowDown")).toEqual({ kind: "move", step: "next" });
  });

  it("moves the selection up on ArrowUp", () => {
    expect(mainViewListKeyAction("ArrowUp")).toEqual({ kind: "move", step: "previous" });
  });

  it("selects on Enter and on Space", () => {
    expect(mainViewListKeyAction("Enter")).toEqual({ kind: "select" });
    expect(mainViewListKeyAction(" ")).toEqual({ kind: "select" });
  });

  it("leaves every other key to the browser", () => {
    for (const key of ["Tab", "a", "Escape", "Home", "End", "PageDown"]) {
      expect(mainViewListKeyAction(key)).toBeNull();
    }
  });
});
