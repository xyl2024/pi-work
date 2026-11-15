import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readJsonSidecar, writeJsonSidecar } from "@/lib/server/json-sidecar";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "json-sidecar-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("readJsonSidecar", () => {
  it("returns the fallback when the file is missing", () => {
    expect(readJsonSidecar(join(dir, "absent.json"), {})).toEqual({});
  });

  it("returns the parsed object", () => {
    const file = join(dir, "store.json");
    writeFileSync(file, JSON.stringify({ a: 1 }), "utf8");
    expect(readJsonSidecar<Record<string, unknown>>(file, {})).toEqual({ a: 1 });
  });

  it("returns the fallback for invalid JSON", () => {
    const file = join(dir, "broken.json");
    writeFileSync(file, "{not json", "utf8");
    expect(readJsonSidecar(file, { ok: true })).toEqual({ ok: true });
  });

  it("returns the fallback for arrays and non-objects", () => {
    const file = join(dir, "array.json");
    writeFileSync(file, "[1, 2]", "utf8");
    expect(readJsonSidecar(file, {})).toEqual({});
  });
});

describe("writeJsonSidecar", () => {
  it("creates missing parent directories and writes pretty JSON with a trailing newline", () => {
    const file = join(dir, "nested", "deep", "store.json");
    writeJsonSidecar(file, { a: 1 });
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe('{\n  "a": 1\n}\n');
  });

  it("restricts the file to owner-only permissions", () => {
    const file = join(dir, "store.json");
    writeJsonSidecar(file, {});
    chmodSync(file, 0o644);
    writeJsonSidecar(file, { a: 1 });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});
