import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root: string;
let dataDir: string;
let seq = 0;

function resetGlobals(): void {
  const g = globalThis as Record<string, unknown>;
  delete g.__piSessionSandboxPoliciesCache;
}

beforeEach(() => {
  resetGlobals();
  seq += 1;
  root = mkdtempSync(join(tmpdir(), `pi-work-session-sandbox-${seq}-`));
  dataDir = join(root, "data");
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  resetGlobals();
  rmSync(root, { recursive: true, force: true });
  delete process.env.PI_WORK_DATA_DIR;
});

function sidecarPath(sessionId: string): string {
  return join(dataDir, "session-permission-mode", `${sessionId}.json`);
}

async function store() {
  return import("@/lib/server/session-sandbox-policy");
}

describe("session sandbox policy sidecar", () => {
  it("keeps the two knobs across a reload", async () => {
    const { readSessionSandboxPolicy, writeSessionSandboxPolicy } = await store();

    expect(writeSessionSandboxPolicy("read-only-session", { mode: "read-only", approval: "never" })).toBe(true);
    resetGlobals();

    expect(readSessionSandboxPolicy("read-only-session")).toEqual({
      mode: "read-only",
      approval: "never",
    });
    expect(JSON.parse(readFileSync(sidecarPath("read-only-session"), "utf8"))).toMatchObject({
      mode: "read-only",
      approval: "never",
    });
  });

  it("writes only the new shape", async () => {
    const { writeSessionSandboxPolicy } = await store();

    writeSessionSandboxPolicy("full-access-session", { mode: "full-access", approval: "never" });

    const written = JSON.parse(readFileSync(sidecarPath("full-access-session"), "utf8")) as Record<string, unknown>;
    expect(Object.keys(written).sort()).toEqual(["approval", "mode", "updatedAt"]);
  });

  it("reads a legacy sidecar value as the mapped pair, without a migration", async () => {
    const { readSessionSandboxPolicy, readSessionSandboxPolicies } = await store();
    mkdirSync(join(dataDir, "session-permission-mode"), { recursive: true });

    const legacy: Record<string, string> = {
      "legacy-confirm": "confirm",
      "legacy-full-access": "full_access",
      "legacy-auto-deny": "auto_deny",
    };
    for (const [sessionId, mode] of Object.entries(legacy)) {
      writeFileSync(sidecarPath(sessionId), JSON.stringify({ mode }), "utf8");
    }

    expect(readSessionSandboxPolicy("legacy-confirm")).toEqual({ mode: "workspace-write", approval: "ask" });
    expect(readSessionSandboxPolicy("legacy-full-access")).toEqual({ mode: "full-access", approval: "never" });
    expect(readSessionSandboxPolicy("legacy-auto-deny")).toEqual({ mode: "workspace-write", approval: "ask" });
    expect(readSessionSandboxPolicies()).toEqual({
      "legacy-full-access": { mode: "full-access", approval: "never" },
    });
  });

  it("falls back to the default for an unknown or unreadable sidecar", async () => {
    const { readSessionSandboxPolicy } = await store();
    mkdirSync(join(dataDir, "session-permission-mode"), { recursive: true });
    writeFileSync(sidecarPath("broken-session"), "{not json", "utf8");

    expect(readSessionSandboxPolicy("broken-session")).toEqual({ mode: "workspace-write", approval: "ask" });
    expect(readSessionSandboxPolicy("absent-session")).toEqual({ mode: "workspace-write", approval: "ask" });
  });

  it("drops the sidecar on delete", async () => {
    const { deleteSessionSandboxPolicy, readSessionSandboxPolicies, writeSessionSandboxPolicy } = await store();

    writeSessionSandboxPolicy("gone-session", { mode: "read-only", approval: "ask" });
    expect(readSessionSandboxPolicies()).toEqual({ "gone-session": { mode: "read-only", approval: "ask" } });

    deleteSessionSandboxPolicy("gone-session");
    expect(readSessionSandboxPolicies()).toEqual({});
  });

  it("refuses unsafe ids and unknown policies", async () => {
    const { readSessionSandboxPolicies, writeSessionSandboxPolicy } = await store();

    expect(writeSessionSandboxPolicy("../../etc/passwd", { mode: "read-only", approval: "ask" })).toBe(false);
    expect(
      writeSessionSandboxPolicy("nonsense-mode", { mode: "unsafe" as never, approval: "ask" }),
    ).toBe(false);
    expect(readSessionSandboxPolicies()).toEqual({});
  });
});
