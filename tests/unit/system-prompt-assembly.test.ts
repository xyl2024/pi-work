import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assembleSystemPromptSegments,
  renderAppendSystemPrompt,
  renderOverrideSystemPrompt,
  SYSTEM_PROMPT_SEGMENTS,
} from "@/lib/server/system-prompt/segments";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import {
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
  ASK_USER_QUESTIONS_TOOL_NAME,
} from "@/lib/shared/ask-user-questions-tool-types";
import { PI_WORK_UI_TOOL_NAME, PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import { SUBAGENT_TOOL_NAME } from "@/lib/shared/subagent";
import {
  WEB_FETCH_SYSTEM_PROMPT_BLOCK,
  WEB_FETCH_TOOL_NAME,
  WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
  WEB_SEARCH_TOOL_NAME,
} from "@/lib/shared/web-tools";
import { hasTools, promptContext, READ_ONLY_SANDBOX as READ_ONLY } from "./system-prompt-context";

let dataDir: string;

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-prompt-assembly-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

const ALL_TOOLS = hasTools([
  ASK_USER_QUESTIONS_TOOL_NAME,
  PI_WORK_UI_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
  WEB_FETCH_TOOL_NAME,
]);

function fullContext(overrides: Parameters<typeof promptContext>[0] = {}) {
  return promptContext({
    sessionHasTool: ALL_TOOLS,
    webGuidance: true,
    memoryBlock: "MEMORY block",
    visualReplies: true,
    ...overrides,
  });
}

describe("system prompt segments: one ordered registry", () => {
  it("declares every pi-work injection once, in the assembled order", () => {
    expect(SYSTEM_PROMPT_SEGMENTS.map((segment) => segment.id)).toEqual([
      "role",
      "override",
      "append-system",
      "sandbox",
      "session-tools",
      "web-guidance",
      "memory",
      "visual-replies",
    ]);
    expect(SYSTEM_PROMPT_SEGMENTS.map((segment) => segment.name)).toEqual([
      "角色",
      "用户覆盖内容",
      "追加系统提示词",
      "沙箱",
      "会话工具",
      "联网引导",
      "记忆提要",
      "界面卡片",
    ]);
  });

  it("renders only the providers that have something to say", () => {
    expect(assembleSystemPromptSegments({ ...promptContext(), baseAppend: [], force: false })).toEqual([
      { id: "role", name: "角色", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "sandbox", name: "沙箱", text: READ_ONLY },
    ]);
  });
});

describe("system prompt assembly: the default channel", () => {
  it("orders role, append system, sandbox, session tools, web guidance, memory and ui", () => {
    const context = fullContext();
    const segments = assembleSystemPromptSegments({
      ...context,
      baseAppend: ["APPEND_SYSTEM user content"],
      force: false,
    });

    expect(segments.map((segment) => segment.id)).toEqual([
      "role",
      "append-system",
      "sandbox",
      "session-tools",
      "web-guidance",
      "memory",
      "visual-replies",
    ]);
    expect(segments.map((segment) => segment.text)).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "APPEND_SYSTEM user content",
      READ_ONLY,
      ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
      `${WEB_SEARCH_SYSTEM_PROMPT_BLOCK}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}`,
      "MEMORY block",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("hands the append system prompt to the loader as one text per segment", () => {
    expect(renderAppendSystemPrompt(fullContext(), ["APPEND_SYSTEM user content"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "APPEND_SYSTEM user content",
      READ_ONLY,
      ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
      `${WEB_SEARCH_SYSTEM_PROMPT_BLOCK}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}`,
      "MEMORY block",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("keeps the subagent catalog in the session tools slot", () => {
    const segments = assembleSystemPromptSegments({
      ...promptContext({ sessionHasTool: hasTools([SUBAGENT_TOOL_NAME]) }),
      baseAppend: [],
      force: false,
    });

    expect(segments.map((segment) => segment.id)).toEqual(["role", "sandbox", "session-tools"]);
    expect(segments[2].text).toContain("## Subagent tool");
  });
});

describe("system prompt assembly: the prefix channel", () => {
  it("drops the session tools block and keeps everything else in place", () => {
    const context = fullContext({ channel: "prefix" });

    expect(renderAppendSystemPrompt(context, ["base"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      READ_ONLY,
      `${WEB_SEARCH_SYSTEM_PROMPT_BLOCK}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}`,
      "MEMORY block",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });
});

describe("system prompt assembly: the override channel", () => {
  it("keeps the addendum free of web guidance, memory and session tools", () => {
    expect(renderAppendSystemPrompt(fullContext({ channel: "override" }), ["base"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      READ_ONLY,
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("puts the role block before the user override text and the pi-work blocks after it", () => {
    const context = fullContext({ channel: "override", overrideText: "USER OVERRIDE" });
    const segments = assembleSystemPromptSegments({ ...context, baseAppend: [], force: true });

    expect(segments.map((segment) => segment.id)).toEqual([
      "role",
      "override",
      "sandbox",
      "web-guidance",
      "memory",
      "visual-replies",
    ]);
    expect(segments.map((segment) => segment.text)).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "USER OVERRIDE",
      READ_ONLY,
      `${WEB_SEARCH_SYSTEM_PROMPT_BLOCK}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}`,
      "MEMORY block",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("joins the whole forced prompt with blank lines", () => {
    const context = fullContext({
      channel: "override",
      overrideText: "USER OVERRIDE",
      sessionHasTool: hasTools([WEB_SEARCH_TOOL_NAME]),
      visualReplies: false,
    });

    expect(renderOverrideSystemPrompt(context)).toBe(
      [PI_WORK_ROLE_PROMPT_BLOCK, "USER OVERRIDE", READ_ONLY, WEB_SEARCH_SYSTEM_PROMPT_BLOCK, "MEMORY block"].join(
        "\n\n",
      ),
    );
  });

  it("leaves a bare override with no pi-work blocks alone", () => {
    expect(
      renderOverrideSystemPrompt(
        promptContext({
          channel: "override",
          overrideText: "USER OVERRIDE",
          sandboxPolicy: promptContext().sandboxPolicy,
        }),
      ),
    ).toBe(`${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE\n\n${READ_ONLY}`);
  });
});

describe("system prompt assembly: the subagent catalog", () => {
  it("reaches a subagent session that inherits its parent's prompt as an override", () => {
    const context = fullContext({
      channel: "override",
      overrideText: "inherited parent prompt",
      webGuidance: true,
      visualReplies: false,
      memoryBlock: null,
      sessionHasTool: hasTools([WEB_FETCH_TOOL_NAME]),
    });

    expect(renderOverrideSystemPrompt(context)).toBe(
      [PI_WORK_ROLE_PROMPT_BLOCK, "inherited parent prompt", READ_ONLY, WEB_FETCH_SYSTEM_PROMPT_BLOCK].join("\n\n"),
    );
  });
});
