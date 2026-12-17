import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import { composeAppendSandboxSegment } from "@/lib/server/sandbox/prompt-segment";
import { renderAppendSystemPrompt, renderOverrideSystemPrompt } from "@/lib/server/system-prompt/segments";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import {
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
  ASK_USER_QUESTIONS_TOOL_NAME,
} from "@/lib/shared/ask-user-questions-tool-types";
import { PI_WORK_UI_TOOL_NAME, PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import {
  WEB_FETCH_SYSTEM_PROMPT_BLOCK,
  WEB_FETCH_TOOL_NAME,
  WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
  WEB_SEARCH_TOOL_NAME,
} from "@/lib/shared/web-tools";
import { hasTools, promptContext, READ_ONLY_SANDBOX } from "./system-prompt-context";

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

  const everySegmentContext = (overrides: Parameters<typeof promptContext>[0] = {}) =>
    promptContext({
      sessionHasTool: hasTools([ASK_USER_QUESTIONS_TOOL_NAME, WEB_SEARCH_TOOL_NAME, PI_WORK_UI_TOOL_NAME]),
      webGuidance: true,
      memoryBlock: "memory",
      visualReplies: true,
      ...overrides,
    });

  it("keeps its own slot between the base append and the session blocks", () => {
    expect(renderAppendSystemPrompt(everySegmentContext(), ["base"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      READ_ONLY_SANDBOX,
      ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
      WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
      "memory",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("keeps its slot in prefix mode", () => {
    expect(renderAppendSystemPrompt(everySegmentContext({ channel: "prefix" }), ["base"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      READ_ONLY_SANDBOX,
      WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
      "memory",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("keeps its slot in override mode, where those sessions still run fenced tools", () => {
    expect(renderAppendSystemPrompt(everySegmentContext({ channel: "override" }), ["base"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      READ_ONLY_SANDBOX,
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("reaches a session whose prompt is replaced wholesale", () => {
    expect(
      renderOverrideSystemPrompt(
        everySegmentContext({
          channel: "override",
          overrideText: "profile prompt",
          sessionHasTool: hasTools([WEB_FETCH_TOOL_NAME]),
          visualReplies: false,
          memoryBlock: "MEMORY",
        }),
      ),
    ).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nprofile prompt\n\n${READ_ONLY_SANDBOX}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}\n\nMEMORY`,
    );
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
