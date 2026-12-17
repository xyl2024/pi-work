import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LiveAppendResourceLoader } from "@/lib/server/system-prompt/append-prompt-loader";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import type { SandboxMode } from "@/lib/shared/sandbox-policy";
import { promptContext, READ_ONLY_SANDBOX, sandboxPolicyIn } from "./system-prompt-context";

const FULL_ACCESS_SANDBOX = "Sandbox mode: full-access. You can write to any directory.";

const created: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

function liveLoader(initial: SandboxMode) {
  let current = initial;
  const agentDir = tempDir("pi-work-loader-agent-");
  const loader = new LiveAppendResourceLoader(
    {
      cwd: tempDir("pi-work-loader-cwd-"),
      agentDir,
      noExtensions: true,
      noSkills: true,
      noContextFiles: true,
      noPromptTemplates: true,
    },
    () => promptContext({ sandboxPolicy: sandboxPolicyIn(current) }),
  );
  return {
    loader,
    agentDir,
    switchTo(mode: SandboxMode) {
      current = mode;
    },
  };
}

describe("the append prompt follows the sandbox policy it is given", () => {
  it("states the session's own mode on the first render, not the default one", () => {
    const { loader } = liveLoader("read-only");

    expect(loader.getAppendSystemPrompt()).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, READ_ONLY_SANDBOX]);
  });

  it("renders the new mode as soon as the policy changes", () => {
    const { loader, switchTo } = liveLoader("read-only");

    switchTo("full-access");

    expect(loader.getAppendSystemPrompt()).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, FULL_ACCESS_SANDBOX]);
  });
});

describe("the loader pi-work hands to the agent session", () => {
  it("renders the fence from the session policy on every read, not once at load time", async () => {
    const { loader, switchTo } = liveLoader("read-only");

    await loader.reload();

    expect(loader.getAppendSystemPrompt()).toContain(READ_ONLY_SANDBOX);

    switchTo("full-access");

    expect(loader.getAppendSystemPrompt()).toContain(FULL_ACCESS_SANDBOX);
  });

  it("keeps the append system lines it was loaded with across policy changes", async () => {
    const { loader, agentDir, switchTo } = liveLoader("workspace-write");

    writeFileSync(join(agentDir, "APPEND_SYSTEM.md"), "base one\n", "utf8");
    await loader.reload();

    expect(loader.getAppendSystemPrompt()).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      expect.stringContaining("base one"),
      expect.stringContaining("workspace-write"),
    ]);

    switchTo("read-only");

    expect(loader.getAppendSystemPrompt()).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      expect.stringContaining("base one"),
      READ_ONLY_SANDBOX,
    ]);
  });
});
