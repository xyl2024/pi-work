import { describe, expect, it } from "vitest";
import { basenameOf } from "@/lib/shared/cwd-basename";
import { filterOpenManagementRows } from "@/lib/shared/open-management";

const ROWS = [
  { cwd: "/home/me/pi-work" },
  { cwd: "/home/me/notes" },
  { cwd: "/srv/gateway" },
];

const nameOf = (cwd: string) => basenameOf(cwd);

const visible = (query: string, name: (cwd: string) => string = nameOf) =>
  filterOpenManagementRows(ROWS, query, name).map((row) => row.cwd);

describe("filterOpenManagementRows", () => {
  it("keeps every project for an empty query", () => {
    expect(visible("")).toEqual(ROWS.map((row) => row.cwd));
    expect(visible("   ")).toEqual(ROWS.map((row) => row.cwd));
  });

  it("matches the project name", () => {
    expect(visible("note")).toEqual(["/home/me/notes"]);
  });

  it("ignores case", () => {
    expect(visible("NOTE")).toEqual(["/home/me/notes"]);
  });

  it("matches the full path too", () => {
    expect(visible("/srv")).toEqual(["/srv/gateway"]);
  });

  it("prefers the alias over the folder name when one exists", () => {
    const alias = (cwd: string) => (cwd === "/home/me/pi-work" ? "Pi Work" : undefined) ?? nameOf(cwd);

    expect(visible("pi wo", alias)).toEqual(["/home/me/pi-work"]);
    expect(visible("notes", alias)).toEqual(["/home/me/notes"]);
  });

  it("returns nothing when no project matches", () => {
    expect(visible("zzz")).toEqual([]);
  });
});
