import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isMemoryEnabledForCwd,
  readMemoryCwdOverrides,
  writeMemoryCwdEnabled,
} from "@/lib/server/memory-cwd-store";
import { createSandbox } from "./sandbox";

const OVERRIDES_FILE = "memory-cwd.json";

function overridesFile(dataDir: string): string {
  return join(dataDir, OVERRIDES_FILE);
}

describe("memory cwd switch: three-state matrix", () => {
  it("keeps a cwd off when the global switch is on and the cwd is unrecorded", () => {
    createSandbox("pi-work-memory-cwd-");

    expect(isMemoryEnabledForCwd("/work/plain", true)).toBe(false);
  });

  it("enables a cwd recorded as on while the global switch stays on", () => {
    createSandbox("pi-work-memory-cwd-");
    writeMemoryCwdEnabled("/work/chosen", true);

    expect(isMemoryEnabledForCwd("/work/chosen", true)).toBe(true);
    expect(isMemoryEnabledForCwd("/work/other", true)).toBe(false);
  });

  it("disables every cwd when the global switch is off, records notwithstanding", () => {
    createSandbox("pi-work-memory-cwd-");
    writeMemoryCwdEnabled("/work/chosen", true);

    expect(isMemoryEnabledForCwd("/work/chosen", false)).toBe(false);
    expect(isMemoryEnabledForCwd("/work/unrecorded", false)).toBe(false);
  });

  it("drops a cwd back to off once its on record is removed", () => {
    createSandbox("pi-work-memory-cwd-");
    writeMemoryCwdEnabled("/work/chosen", true);
    writeMemoryCwdEnabled("/work/chosen", false);

    expect(isMemoryEnabledForCwd("/work/chosen", true)).toBe(false);
    expect(readMemoryCwdOverrides()).toEqual({});
  });
});

describe("memory cwd switch: override store", () => {
  it("persists only the cwds that were explicitly turned on", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-");

    writeMemoryCwdEnabled("/work/off", false);
    writeMemoryCwdEnabled("/work/on", true);

    expect(JSON.parse(readFileSync(overridesFile(sandbox.dataDir), "utf8"))).toEqual({
      "/work/on": true,
    });
    expect(readMemoryCwdOverrides()).toEqual({ "/work/on": true });
  });

  it("removes the file when the last on record disappears", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-");
    writeMemoryCwdEnabled("/work/on", true);

    writeMemoryCwdEnabled("/work/on", false);

    expect(existsSync(overridesFile(sandbox.dataDir))).toBe(false);
    expect(readMemoryCwdOverrides()).toEqual({});
  });

  it("writes atomically, leaving no temp file behind", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-");

    writeMemoryCwdEnabled("/work/on", true);

    expect(readdirSync(sandbox.dataDir).filter((name) => name.includes(".tmp"))).toEqual([]);
    expect(readMemoryCwdOverrides()).toEqual({ "/work/on": true });
  });

  it("drops entries that are not an explicit true", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-");
    mkdirSync(sandbox.dataDir, { recursive: true });
    writeFileSync(
      overridesFile(sandbox.dataDir),
      JSON.stringify({ "/work/on": true, "/work/off": false, "/work/junk": "no" }),
      "utf8",
    );

    expect(readMemoryCwdOverrides()).toEqual({ "/work/on": true });
    expect(isMemoryEnabledForCwd("/work/off", true)).toBe(false);
  });

  it("reads a pre-change file of explicit off records as every cwd off", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-");
    mkdirSync(sandbox.dataDir, { recursive: true });
    writeFileSync(overridesFile(sandbox.dataDir), JSON.stringify({ "/work/old": false }), "utf8");

    expect(readMemoryCwdOverrides()).toEqual({});
    expect(isMemoryEnabledForCwd("/work/old", true)).toBe(false);
  });

  it("refuses to overwrite an override file it cannot parse", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-");
    mkdirSync(sandbox.dataDir, { recursive: true });
    writeFileSync(overridesFile(sandbox.dataDir), "{ not json", "utf8");

    expect(() => writeMemoryCwdEnabled("/work/on", true)).toThrow();
    expect(readFileSync(overridesFile(sandbox.dataDir), "utf8")).toBe("{ not json");
  });
});
