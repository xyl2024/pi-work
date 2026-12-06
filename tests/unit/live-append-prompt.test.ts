import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveSandboxPolicy, type ResolvedSandboxPolicy } from "@/lib/server/sandbox/policy";
import { SandboxAwareResourceLoader } from "@/lib/server/sandbox/append-prompt-loader";
import { LiveAppendSystemPrompt } from "@/lib/server/sandbox/prompt-segment";
import type { SandboxMode } from "@/lib/shared/sandbox-policy";

const CWD = "/work/project";

function policy(mode: SandboxMode): ResolvedSandboxPolicy {
  return resolveSandboxPolicy({ mode, approval: "ask" }, CWD);
}

function appendPromptOf(initial: SandboxMode) {
  let current = initial;
  const append = new LiveAppendSystemPrompt(
    () => policy(current),
    (baseAppend, sandboxBlock) => [sandboxBlock, ...baseAppend],
  );
  return {
    append,
    switchTo(mode: SandboxMode) {
      current = mode;
    },
  };
}

describe("the append prompt follows the sandbox policy it is given", () => {
  it("states the session's own mode on the first render, not the default one", () => {
    const { append } = appendPromptOf("read-only");

    expect(append.render()[0]).toContain("read-only");
    expect(append.render().join("\n")).not.toContain("workspace-write");
  });

  it("renders the new mode as soon as the policy changes", () => {
    const { append, switchTo } = appendPromptOf("read-only");
    const before = append.render()[0];

    switchTo("full-access");

    expect(append.render()[0]).not.toBe(before);
    expect(append.render()[0]).toContain("full-access");
  });

  it("keeps the append lines it was loaded with across policy changes", () => {
    const { append, switchTo } = appendPromptOf("workspace-write");

    expect(append.withBaseAppend(["base one", "base two"])).toEqual([
      expect.stringContaining("workspace-write"),
      "base one",
      "base two",
    ]);

    switchTo("read-only");

    expect(append.render().slice(1)).toEqual(["base one", "base two"]);
    expect(append.render()[0]).toContain("read-only");
  });
});

describe("the loader pi-work hands to the agent session", () => {
  const created: string[] = [];

  afterEach(() => {
    while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
  });

  it("renders the fence from the session policy on every read, not once at load time", () => {
    const cwd = mkdtempSync(join(tmpdir(), "pi-work-loader-cwd-"));
    const agentDir = mkdtempSync(join(tmpdir(), "pi-work-loader-agent-"));
    created.push(cwd, agentDir);
    let current: SandboxMode = "read-only";
    const append = new LiveAppendSystemPrompt(
      () => policy(current),
      (baseAppend, sandboxBlock) => [sandboxBlock, ...baseAppend],
    );
    const loader = new SandboxAwareResourceLoader(
      { cwd, agentDir, noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true },
      append,
    );

    expect(loader.getAppendSystemPrompt()[0]).toContain("read-only");

    current = "full-access";

    expect(loader.getAppendSystemPrompt()[0]).toContain("full-access");
  });
});
