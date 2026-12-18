import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAppendSystemPromptBase } from "@/lib/server/system-prompt/append-base";

const created: string[] = [];

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

describe("pi-work append system prompt base reader", () => {
  it("reads the global APPEND_SYSTEM.md", () => {
    const agentDir = tempDir("pi-work-append-agent-");
    const cwd = tempDir("pi-work-append-cwd-");
    writeFileSync(join(agentDir, "APPEND_SYSTEM.md"), "\uFEFFbase one\n", "utf8");

    expect(loadAppendSystemPromptBase({ cwd, agentDir })).toEqual(["base one\n"]);
  });

  it("prefers the project file under .pi", () => {
    const agentDir = tempDir("pi-work-append-agent-");
    const cwd = tempDir("pi-work-append-cwd-");
    mkdirSync(join(cwd, ".pi"), { recursive: true });
    writeFileSync(join(agentDir, "APPEND_SYSTEM.md"), "global\n", "utf8");
    writeFileSync(join(cwd, ".pi", "APPEND_SYSTEM.md"), "project\n", "utf8");

    expect(loadAppendSystemPromptBase({ cwd, agentDir })).toEqual(["project\n"]);
  });

  it("returns no base when neither file exists", () => {
    expect(
      loadAppendSystemPromptBase({
        cwd: tempDir("pi-work-append-cwd-"),
        agentDir: tempDir("pi-work-append-agent-"),
      }),
    ).toEqual([]);
  });
});
