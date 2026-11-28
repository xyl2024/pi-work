import { describe, expect, it } from "vitest";

import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import { PI_CORE_PROMPT_TRANSLATIONS } from "@/lib/server/system-prompt-i18n/dict-pi-core";
import { PI_WORK_PROMPT_TRANSLATIONS } from "@/lib/server/system-prompt-i18n/dict-pi-work";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { createWaitCommandTool } from "@/lib/server/wait-command-tool";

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
    ];
    const snippets = tools.map((tool) => tool.promptSnippet).filter((snippet): snippet is string => !!snippet);
    const guidelines = tools.flatMap((tool) => tool.promptGuidelines ?? []);

    expect(snippets.length).toBeGreaterThan(0);
    for (const text of [...snippets, ...guidelines]) {
      expect(/\p{Script=Han}/u.test(translateSystemPrompt(text, "zh")), text).toBe(true);
    }
  });
});
