import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import { composeAppendSandboxSegment } from "@/lib/server/sandbox/prompt-segment";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import {
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
  ASK_USER_QUESTIONS_TOOL_NAME,
} from "@/lib/shared/ask-user-questions-tool-types";
import { PI_WORK_UI_TOOL_NAME, PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import { READ_ONLY_SANDBOX } from "./system-prompt-context";

const created: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pi-work-sandbox-prompt-"));
  created.push(dir);
  return realpathSync(dir);
}

const originalTmpdir = process.env.TMPDIR;

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
  if (originalTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = originalTmpdir;
});

const READ_ONLY = "Sandbox mode: read-only. You can read files but cannot write, modify or delete anything.";
const FULL_ACCESS = "Sandbox mode: full-access. You can write to any directory.";
const WORKSPACE_PREFIX =
  "Sandbox mode: workspace-write. You can write files only inside these directories; every other path is read-only:";
const ESCALATION_HINTS = /sandbox_permissions|escalat|approv|permission|request|allow/i;

describe("sandbox prompt segment", () => {
  it("states the read-only fence without promising any writable path", () => {
    const segment = composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, tempDir()),
    );

    expect(segment).toBe(READ_ONLY);
  });

  it("states the full-access fence as anywhere writable", () => {
    expect(composeAppendSandboxSegment(resolveSandboxPolicy({ mode: "full-access", approval: "ask" }, tempDir()))).toBe(
      FULL_ACCESS,
    );
  });

  it("interpolates the session cwd and the real temp directory for workspace-write", () => {
    const cwd = tempDir();
    const segment = composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd),
    );

    expect(segment).toBe(`${WORKSPACE_PREFIX}\n- ${cwd}\n- ${realpathSync(tmpdir())}`);
  });

  it("follows TMPDIR instead of hardcoding /tmp", () => {
    const cwd = tempDir();
    const movedTmp = tempDir();
    process.env.TMPDIR = movedTmp;

    const segment = composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd),
    );

    expect(segment).toContain(`\n- ${movedTmp}`);
    expect(segment.split("\n").filter((line) => line.startsWith("- "))).toEqual([`- ${cwd}`, `- ${movedTmp}`]);
  });

  it("only states the fence, never how to widen it", () => {
    for (const mode of ["read-only", "workspace-write", "full-access"] as const) {
      const segment = composeAppendSandboxSegment(resolveSandboxPolicy({ mode, approval: "ask" }, tempDir()));
      expect(segment, mode).not.toMatch(ESCALATION_HINTS);
    }
  });

  const everyPrompt = (
    overrides: Partial<Parameters<typeof renderRequestSystemPrompt>[1]> = {},
    channel: { channel: "default" | "prefix" | "override"; prefix?: string; overrideText?: string } = {
      channel: "default",
    },
  ) =>
    renderRequestSystemPrompt(channel, {
      cwd: "/work/project",
      toolNames: [ASK_USER_QUESTIONS_TOOL_NAME, PI_WORK_UI_TOOL_NAME],
      sandboxPolicy: resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, "/work/project"),
      memoryBlock: "memory",
      visualReplies: true,
      language: "en",
      ...overrides,
    });

  const addendum = (result: ReturnType<typeof everyPrompt>) =>
    result.segments
      .filter((segment) =>
        ["role", "override", "append-system", "sandbox", "session-tools", "memory", "visual-replies"].includes(
          segment.id,
        ),
      )
      .map((segment) => ({ id: segment.id, text: segment.text }));

  it("keeps its own slot between the base append and the session blocks", () => {
    expect(addendum(everyPrompt({ appendBase: ["base"] }))).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "append-system", text: "base" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "session-tools", text: ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK },
      { id: "memory", text: "memory" },
      { id: "visual-replies", text: PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK },
    ]);
  });

  it("keeps its slot in prefix mode", () => {
    const result = everyPrompt({}, { channel: "prefix", prefix: "PREFIX" });
    expect(result.text.startsWith("PREFIX\n\n")).toBe(true);
    expect(addendum(result)).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "memory" },
      { id: "visual-replies", text: PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK },
    ]);
  });

  it("keeps its slot in override mode, where those sessions still run fenced tools", () => {
    expect(addendum(everyPrompt({}, { channel: "override", overrideText: "profile prompt" }))).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "override", text: "profile prompt" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "memory" },
      { id: "visual-replies", text: PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK },
    ]);
  });

  it("reaches a session whose prompt is replaced wholesale", () => {
    const result = everyPrompt(
      { toolNames: [], visualReplies: false, memoryBlock: "MEMORY" },
      { channel: "override", overrideText: "profile prompt" },
    );
    expect(result.text).toBe(`${PI_WORK_ROLE_PROMPT_BLOCK}\n\nprofile prompt\n\n${READ_ONLY_SANDBOX}\n\nMEMORY`);
  });
});

describe("sandbox prompt segment translation", () => {
  it("turns the fence into chinese but leaves the interpolated paths untouched", () => {
    const cwd = tempDir();
    const segment = composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd),
    );

    expect(translateSystemPrompt(segment, "zh")).toBe(
      `沙箱模式：工作区可写。只有这些目录里可以写文件，其他路径一律只读：\n- ${cwd}\n- ${realpathSync(tmpdir())}`,
    );
  });

  it("covers the read-only and full-access fences too", () => {
    const readOnly = composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, tempDir()),
    );
    const fullAccess = composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "full-access", approval: "ask" }, tempDir()),
    );

    expect(translateSystemPrompt(readOnly, "zh")).toBe("沙箱模式：只读。你可以读文件，但不能写、修改或删除任何东西。");
    expect(translateSystemPrompt(fullAccess, "zh")).toBe("沙箱模式：完全访问。任何目录都可以写。");
  });
});
