import { describe, expect, it } from "vitest";
import { reconcileMainViewSelection, stepMainViewSelection } from "@/lib/shared/main-view-selection";

const ids = ["daily", "nightly", "flaky"];

describe("stepMainViewSelection", () => {
  it("has nowhere to go in an empty list", () => {
    expect(stepMainViewSelection([], null, "next")).toBeNull();
    expect(stepMainViewSelection([], "daily", "previous")).toBeNull();
  });

  it("stays on the only row of a single row list", () => {
    expect(stepMainViewSelection(["daily"], "daily", "next")).toBe("daily");
    expect(stepMainViewSelection(["daily"], "daily", "previous")).toBe("daily");
  });

  it("moves one row at a time", () => {
    expect(stepMainViewSelection(ids, "daily", "next")).toBe("nightly");
    expect(stepMainViewSelection(ids, "nightly", "previous")).toBe("daily");
  });

  it("stops at both ends instead of wrapping around", () => {
    expect(stepMainViewSelection(ids, "flaky", "next")).toBe("flaky");
    expect(stepMainViewSelection(ids, "daily", "previous")).toBe("daily");
  });

  it("enters the list from the top going down and from the bottom going up", () => {
    expect(stepMainViewSelection(ids, null, "next")).toBe("daily");
    expect(stepMainViewSelection(ids, null, "previous")).toBe("flaky");
  });

  it("enters the list the same way when the remembered row is gone", () => {
    expect(stepMainViewSelection(ids, "deleted", "next")).toBe("daily");
    expect(stepMainViewSelection(ids, "deleted", "previous")).toBe("flaky");
  });
});

describe("reconcileMainViewSelection", () => {
  it("clears the selection when the list is empty", () => {
    expect(reconcileMainViewSelection([], "daily", ids)).toEqual({ action: "clear" });
    expect(reconcileMainViewSelection([], null, ids)).toEqual({ action: "clear" });
  });

  it("keeps the selected row while it is still listed", () => {
    expect(reconcileMainViewSelection(ids, "nightly", ids)).toEqual({ action: "keep", id: "nightly" });
  });

  it("picks the first row when nothing is selected", () => {
    expect(reconcileMainViewSelection(ids, null)).toEqual({ action: "select", id: "daily" });
  });

  it("moves to the row that took the deleted one's place", () => {
    expect(reconcileMainViewSelection(["daily", "flaky"], "nightly", ids)).toEqual({ action: "select", id: "flaky" });
  });

  it("falls back to the new last row when the deleted one was last", () => {
    expect(reconcileMainViewSelection(["daily", "nightly"], "flaky", ids)).toEqual({ action: "select", id: "nightly" });
  });

  it("picks the first row when the selected id was never in the previous list", () => {
    expect(reconcileMainViewSelection(ids, "unknown", ids)).toEqual({ action: "select", id: "daily" });
  });
});
