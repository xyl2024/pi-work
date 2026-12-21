import { describe, expect, it } from "vitest";

import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import { PI_CORE_PROMPT_TRANSLATIONS } from "@/lib/server/system-prompt-i18n/dict-pi-core";
import { PI_WORK_PROMPT_TRANSLATIONS } from "@/lib/server/system-prompt-i18n/dict-pi-work";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { composeAppendSandboxSegment } from "@/lib/server/sandbox/prompt-segment";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import { buildSubagentSystemPromptBlock } from "@/lib/server/subagent-tool";
import { ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/ask-user-questions-tool-types";
import { PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import { createWaitCommandTool } from "@/lib/server/wait-command-tool";
import { piWorkTools } from "@/lib/server/self-tools/pi-work-tools";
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
      ...piWorkTools,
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

  it("covers the three tool guideline blocks with per-line entries and renders them as before", () => {
    const entries = new Set(PI_WORK_PROMPT_TRANSLATIONS.map((entry) => entry.en));
    const blocks: [string, string, string][] = [
      [
        "ask_user_questions",
        ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
        '## ask_user_questions 工具使用指南\n- 在继续之前需要用户做决定时，使用 ask_user_questions。\n- 调用它会结束你这一轮：问题会以卡片形式挂给用户，这一轮就停在这里。不要再等结果，也不要重复提问。\n- 用户的答案之后会作为一条普通的用户消息到来。在下一轮读那条消息；不会有工具结果返回。\n- 单独调用它，作为你消息里唯一的工具调用，这样这一轮能干净地停在问题上。\n- 每次调用可携带 1-5 个问题；相关的决定放在同一次调用里。\n- 每个问题必须有 2-4 个选项。\n- 每个问题必须把至少一个选项标为推荐：`recommended: { reason: "..." }`。单选题必须恰好标一个；多选题可以标多个，每个都要有自己的理由。问题没有推荐时该工具会返回错误。\n- 把理由写在 `recommended` 字段里，不要写在 label 里。「(Recommended)」这样的 label 后缀只是给不知道该字段的模型留的兼容通道：渲染 label 时会被剥离，但仍算推荐。\n- 推荐只是建议，不是选择：永远不会替用户预选。\n- 多个选项都有效时设 multiSelect true。\n- 问题默认必答；可选问题用 required false。\n- 会自动追加一个 Other 选项，不要自己再加。\n- 定时任务中或没有用户在场时不要调用此工具。\n',
      ],
      [
        "subagent",
        buildSubagentSystemPromptBlock([]),
        '## 子代理工具 `subagent`\n- 把相互独立、边界清晰的任务委派给子代理；任务互不依赖时，在一条消息里同时发出多个 `subagent` 调用。\n- `subagent_name` 从已配置的子代理中选择一个：\n  - （尚未配置任何子代理；请让用户在 设置 → 子代理 中创建一个）\n- 优先用只读的 explorer 来探索代码库，而不是自己探索；把改动、文件或问题交给子代理审阅时，说明评判标准。\n- `wait` 超时只是结束了观察：任务仍在运行，没有失败也没有取消。再次调用 `action: "wait"` 即可继续观察。\n- 子代理因超时、中断或未知原因停止时，优先用 `action: "continue"` 继续同一个会话，而不是重新 spawn；新 spawn 会丢掉子会话已经积累的上下文。\n',
      ],
      [
        "pi_work_ui",
        PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
        '## 可视化回复（pi_work_ui）\n\n- 当真正的答案适合用图表、一组数字或卡片表达时，调用 `pi_work_ui` 工具，而不是把标记写进回复里；普通对话保持纯文本。\n- 会话里画第一张卡片之前，先用 `action: "list"` 调一次 `pi_work_ui`，看按分组列出的全部组件。然后挑出你要用的组件：`get_schema` 读它们的签名，`render` 提交。\n- `render` 接受的是 OpenUI Lang，不是 JSON：`root = Stack([header, trend])`，一个组件一条语句，`root` 必须是 `Stack`。\n- 优先一张把话说全的卡片，而不是好几张小卡片；卡片已经展示的内容不要在正文里重复。\n- `render` 返回错误时，读错误、改程序，在同一轮里再次调用 `render`。绝不要停下来问用户。\n- `render` 成功只返回一行确认。不要把程序贴回回复里。',
      ],
    ];

    for (const [name, block, chinese] of blocks) {
      expect(entries.has(block), `${name} still has a whole-block entry`).toBe(false);
      const lines = block.split("\n").filter((line) => line.trim().length > 0);
      expect(lines.length, name).toBeGreaterThan(5);
      for (const line of lines) expect(entries.has(line), `${name}: ${line}`).toBe(true);
      expect(translateSystemPrompt(block, "zh"), name).toBe(chinese);
    }
  });
});
