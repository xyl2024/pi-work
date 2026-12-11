import { describe, expect, it } from "vitest";

import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import { PI_CORE_PROMPT_TRANSLATIONS } from "@/lib/server/system-prompt-i18n/dict-pi-core";
import { PI_WORK_PROMPT_TRANSLATIONS } from "@/lib/server/system-prompt-i18n/dict-pi-work";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { PI_WORK_ROLE_PROMPT_BLOCK, webToolGuidanceBlocks } from "@/lib/server/web-tool-guidance";
import { composeAppendSandboxSegment } from "@/lib/server/sandbox/prompt-segment";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import { buildSubagentSystemPromptBlock } from "@/lib/server/subagent-tool";
import { ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/ask-user-questions-tool-types";
import { PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import { createWaitCommandTool } from "@/lib/server/wait-command-tool";
import { piWorkCallTool } from "@/lib/server/self-tools/pi-work-call";
import { buildAskUserQuestionsTool } from "@/lib/server/ask-user-questions-tool";
import { piWorkUiTool } from "@/lib/server/pi-work-ui-tool";
import { celebrateTool } from "@/lib/server/celebrate-tool";
import { subagentTool } from "@/lib/server/subagent-tool";
import { webFetchTool, webSearchTool } from "@/lib/server/web-tools";

const ENGLISH_LINE = /^[-\s`]*[A-Za-z][A-Za-z0-9 ,.;:'"()\-/*_`#]*$/;

const PI_WORK_PROMPT_BLOCKS: [string, string][] = [
  ["ask_user_questions", ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK],
  ["pi_work_ui", PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK],
  ["subagent", buildSubagentSystemPromptBlock()],
  ["role", PI_WORK_ROLE_PROMPT_BLOCK],
  [
    "sandbox",
    composeAppendSandboxSegment(
      resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, "/home/alone/p/pi-work"),
    ),
  ],
  ...webToolGuidanceBlocks(() => true).map((block, i): [string, string] => [`web[${i}]`, block]),
];

const SAMPLE_PROMPT = [
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.",
  "<tools>",
  "- read: Read file contents",
  "",
  "Additional tools may be available.",
  "</tools>",
  "<rules>",
  "- Be concise in your responses",
  "</rules>",
  "<skills>",
  "",
  "The following skills provide specialized instructions for specific tasks.",
  "Use the read tool to load a skill's file when the task matches its description.",
  "<available_skills>",
  "  <skill>",
  "    <name>code-review</name>",
  "    <description>Review the changes since a fixed point.</description>",
  "    <location>/home/x/SKILL.md</location>",
  "  </skill>",
  "</available_skills>",
  "</skills>",
  "<cwd>",
  "/home/alone/p/pi-work",
  "</cwd>",
].join("\n");

describe("translateSystemPrompt", () => {
  it("keeps the prompt untouched for english", () => {
    expect(translateSystemPrompt(SAMPLE_PROMPT, "en")).toBe(SAMPLE_PROMPT);
  });

  it("translates known english sentences to chinese", () => {
    const translated = translateSystemPrompt(SAMPLE_PROMPT, "zh");
    expect(translated).toContain("你是运行在 pi（一个 coding agent 框架）里的编码助手");
    expect(translated).toContain("可能还有其他可用工具。");
    expect(translated).toContain("回复保持简洁");
    expect(translated).toContain("读取文件内容");
    expect(translated).not.toContain("Be concise in your responses");
    expect(translated).not.toContain("Additional tools may be available.");
  });

  it("keeps tags, paths and skill entries intact", () => {
    const translated = translateSystemPrompt(SAMPLE_PROMPT, "zh");
    expect(translated).toContain("<tools>");
    expect(translated).toContain("</skills>");
    expect(translated).toContain("/home/alone/p/pi-work");
    expect(translated).toContain("<description>Review the changes since a fixed point.</description>");
  });

  it("is idempotent, so display-side re-translation stays stable", () => {
    const once = translateSystemPrompt(SAMPLE_PROMPT, "zh");
    expect(translateSystemPrompt(once, "zh")).toBe(once);
  });

  it("covers every dictionary entry with a distinct non-empty translation", () => {
    for (const entry of [...PI_CORE_PROMPT_TRANSLATIONS, ...PI_WORK_PROMPT_TRANSLATIONS]) {
      expect(entry.en.length).toBeGreaterThan(0);
      expect(entry.zh.length).toBeGreaterThan(0);
      if (!/\p{Script=Han}/u.test(entry.en)) expect(entry.zh).not.toBe(entry.en);
    }
  });

  it("translates every tool snippet and guideline these tools put in the system prompt", () => {
    const tools = [
      createWaitCommandTool(),
      createPiWorkBashTool("/tmp"),
      createPiWorkPowerShellTool("/tmp"),
      piWorkCallTool,
      ...buildAskUserQuestionsTool({ source: "user" }),
      piWorkUiTool,
      celebrateTool,
      subagentTool,
      webSearchTool,
      webFetchTool,
    ];
    const snippets = tools.map((tool) => tool.promptSnippet).filter((snippet): snippet is string => !!snippet);
    const guidelines = tools.flatMap((tool) => tool.promptGuidelines ?? []);

    expect(snippets.length).toBeGreaterThan(0);
    for (const text of [...snippets, ...guidelines]) {
      expect(/\p{Script=Han}/u.test(translateSystemPrompt(text, "zh")), text).toBe(true);
    }
  });

  it("translates the pi_work_ui tool block", () => {
    const translated = translateSystemPrompt(PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK, "zh");
    expect(/\p{Script=Han}/u.test(translated)).toBe(true);
    expect(translated).not.toContain("Prefer one card that says it whole");
  });

  it("translates every pi-work prompt block without leaving english lines", () => {
    expect(PI_WORK_PROMPT_BLOCKS.length).toBeGreaterThan(4);
    for (const [name, block] of PI_WORK_PROMPT_BLOCKS) {
      const leftover = translateSystemPrompt(block, "zh")
        .split("\n")
        .filter((line) => ENGLISH_LINE.test(line.trim()) && !line.trim().startsWith("#") && /[A-Za-z]{4,}/.test(line));
      expect(leftover, `${name}: ${leftover.join(" | ")}`).toEqual([]);
    }
  });
});
