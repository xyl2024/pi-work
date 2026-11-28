import { describe, expect, it } from "vitest";
import { filterMainViewRows, matchesMainViewQuery } from "@/lib/shared/main-view-filter";

const rows = [
  { id: "a", name: "Daily report", path: "/work/report" },
  { id: "b", name: "Nightly backup", path: "/work/ops" },
  { id: "c", name: "Empty", path: "" },
];

const fields = (row: (typeof rows)[number]) => [row.name, row.path];

describe("filterMainViewRows", () => {
  it("keeps every row when the query is blank", () => {
    expect(filterMainViewRows(rows, "", fields)).toEqual(rows);
    expect(filterMainViewRows(rows, "   ", fields)).toEqual(rows);
  });

  it("matches any field, ignoring case and surrounding whitespace", () => {
    expect(filterMainViewRows(rows, "  NIGHTLY ", fields).map((row) => row.id)).toEqual(["b"]);
    expect(filterMainViewRows(rows, "/WORK/OPS", fields).map((row) => row.id)).toEqual(["b"]);
  });

  it("returns a fresh array so callers can sort without touching the source", () => {
    const filtered = filterMainViewRows(rows, "", fields);
    expect(filtered).not.toBe(rows);
  });

  it("returns nothing when no field matches", () => {
    expect(filterMainViewRows(rows, "zzz", fields)).toEqual([]);
  });

  it("treats an empty query as a match and an empty field as no match", () => {
    expect(matchesMainViewQuery("", [""])).toBe(true);
    expect(matchesMainViewQuery("x", ["", "x"])).toBe(true);
    expect(matchesMainViewQuery("x", [""])).toBe(false);
  });
});
