import {
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  loadProjectContextFiles as piLoadProjectContextFiles,
  type Skill,
} from "@earendil-works/pi-coding-agent";
import { buildSystemPrompt as buildPiSystemPrompt } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/system-prompt.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildAskUserQuestionsTool,
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
} from "@/lib/server/ask-user-questions-tool";
import { builtinExtensionToolDefinitions } from "@/lib/server/builtin-extensions";
import { celebrateTool } from "@/lib/server/celebrate-tool";
import { composeAppendSandboxSegment } from "@/lib/server/sandbox/prompt-segment";
import { createPiWorkEditTool, createPiWorkReadTool, createPiWorkWriteTool } from "@/lib/server/pi-work-fs-tools";
import { piWorkUiTool } from "@/lib/server/pi-work-ui-tool";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { loadProjectContextFiles } from "@/lib/server/system-prompt/project-context";
import { renderSystemPrompt, type SystemPromptRenderInput } from "@/lib/server/system-prompt/renderer";
import { assembleSystemPromptSegments, renderOverrideSystemPrompt } from "@/lib/server/system-prompt/segments";
import type { SystemPromptSessionContext } from "@/lib/server/system-prompt/segments";
import {
  PI_WORK_TOOL_PROMPT_CONTRIBUTIONS,
  PI_TRANSCRIPT_SOURCE,
  toolPromptContribution,
} from "@/lib/server/system-prompt/tool-contributions";
import { normalizePromptGuidelines, normalizePromptSnippet } from "@/lib/server/system-prompt/transcript";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import { runSystemPromptPipeline } from "@/lib/server/system-prompt/pipeline";
import { piWorkTools } from "@/lib/server/self-tools/pi-work-tools";
import { buildSubagentSystemPromptBlock, subagentTool } from "@/lib/server/subagent-tool";
import { createWaitCommandTool } from "@/lib/server/wait-command-tool";
import { webFetchTool, webSearchTool } from "@/lib/server/web-tools";
import { PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { sandboxPolicyIn } from "./system-prompt-context";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

function actualTools() {
  const readOnly = () => sandboxPolicyIn("read-only");
  return [
    createReadToolDefinition("/work/project"),
    createEditToolDefinition("/work/project"),
    createWriteToolDefinition("/work/project"),
    createGrepToolDefinition("/work/project"),
    createFindToolDefinition("/work/project"),
    createLsToolDefinition("/work/project"),
    createPiWorkReadTool("/work/project", readOnly),
    createPiWorkEditTool("/work/project", readOnly),
    createPiWorkWriteTool("/work/project", readOnly),
    createPiWorkBashTool("/work/project"),
    createPiWorkPowerShellTool("/work/project"),
    createWaitCommandTool(),
    subagentTool,
    webSearchTool,
    webFetchTool,
    ...buildAskUserQuestionsTool({ source: "user" }),
    celebrateTool,
    piWorkUiTool,
    ...piWorkTools,
    ...builtinExtensionToolDefinitions(),
  ];
}

function piToolPromptMaps() {
  const snippets: Record<string, string> = {};
  const guidelines: Record<string, string[]> = {};
  for (const tool of actualTools()) {
    const snippet = normalizePromptSnippet(tool.promptSnippet);
    if (snippet) snippets[tool.name] = snippet;
    const normalized = normalizePromptGuidelines(tool.promptGuidelines);
    if (normalized.length > 0) guidelines[tool.name] = normalized;
  }
  return { snippets, guidelines };
}

function piSkills(skills: SystemPromptRenderInput["skills"]): Skill[] {
  return (skills ?? []).map(
    (skill) =>
      ({
        name: skill.name,
        description: skill.description,
        filePath: skill.filePath,
        baseDir: skill.filePath,
        sourceInfo: { source: "user", scope: "user" },
        disableModelInvocation: skill.disableModelInvocation === true,
      }) as Skill,
  );
}

function currentProductionPrompt(input: SystemPromptRenderInput): string {
  const language = input.language ?? "en";
  const context: SystemPromptSessionContext = {
    channel: input.channel,
    sandboxPolicy: input.sandboxPolicy,
    sessionHasTool: (name) => input.tools.includes(name),
    memoryBlock: input.memoryBlock ?? null,
    visualReplies: input.visualReplies,
    overrideText: input.overrideText ?? null,
  };
  if (input.channel === "override") {
    return translateSystemPrompt(renderOverrideSystemPrompt(context), language);
  }
  const baseAppend = input.channel === "default" ? (input.appendBase ?? []) : [];
  const appendSegments = assembleSystemPromptSegments({ ...context, baseAppend: [...baseAppend], force: false });
  const maps = piToolPromptMaps();
  const prompt = buildPiSystemPrompt({
    cwd: input.cwd,
    selectedTools: [...input.tools],
    hiddenTools: [...(input.hiddenTools ?? [])],
    toolSnippets: maps.snippets,
    toolGuidelines: maps.guidelines,
    promptGuidelines: [...(input.promptGuidelines ?? [])],
    appendSystemPrompt: appendSegments.map((segment) => segment.text).join("\n\n"),
    contextFiles: [...(input.contextFiles ?? [])],
    skills: input.channel === "default" ? piSkills(input.skills) : [],
  });
  return runSystemPromptPipeline({
    systemPrompt: prompt,
    channel: input.channel,
    prefix: input.prefix ?? null,
    override: null,
    stripDefaultSections: Boolean(input.stripDefaultSections),
    piDocsManaged: input.channel === "default",
    piDocsEnabled: () => input.piDocsEnabled !== false,
    language,
  });
}

const BASIC_TOOLS = ["read", "bash", "edit", "write"];

const SKILLS: NonNullable<SystemPromptRenderInput["skills"]> = [
  {
    name: "code-review",
    description: 'Review <changes> & report "findings"',
    filePath: "/home/x/.pi/agent/skills/code-review/SKILL.md",
  },
  {
    name: "manual",
    description: "Only invoked by hand",
    filePath: "/home/x/.pi/agent/skills/manual/SKILL.md",
    disableModelInvocation: true,
  },
];

const CONTEXT_FILES = [
  { path: "/repo/AGENTS.md", content: "# Repo rules\n\nBe careful." },
  { path: "/repo/app/AGENTS.md", content: "# App rules" },
];

const MEMORY_BLOCK = [
  "<memory>",
  "Memory guidelines:",
  "- Memory notes are the only memory content",
  "Current memory digest:",
  "- note one",
  "</memory>",
].join("\n");

function richInput(overrides: Partial<SystemPromptRenderInput> = {}): SystemPromptRenderInput {
  return {
    channel: "default",
    cwd: "/work/project",
    tools: [
      ...BASIC_TOOLS,
      "wait_command",
      "ask_user_questions",
      "web_search",
      "web_fetch",
      "celebrate",
      "pi_work_ui",
      "pi_work_list_tools",
      "mystery_tool",
    ],
    skills: SKILLS,
    contextFiles: CONTEXT_FILES,
    sandboxPolicy: sandboxPolicyIn("workspace-write", "/work/project"),
    memoryBlock: MEMORY_BLOCK,
    visualReplies: true,
    appendBase: ["APPEND_SYSTEM user content"],
    language: "en",
    ...overrides,
  };
}

describe("owned system prompt renderer: transcript parity with pi 1.8.0", () => {
  it("records the pi transcript source version", () => {
    expect(PI_TRANSCRIPT_SOURCE).toEqual({
      package: "@earendil-works/pi-coding-agent",
      version: "1.8.0",
    });
  });

  it("matches the actual tool definitions for every contribution in the table", () => {
    const tools = actualTools();
    for (const tool of tools) {
      const contribution = toolPromptContribution(tool.name);
      if (!contribution) continue;
      expect(contribution.snippet, tool.name).toBe(normalizePromptSnippet(tool.promptSnippet));
      expect([...contribution.guidelines], tool.name).toEqual(normalizePromptGuidelines(tool.promptGuidelines));
    }
  });

  it("lists every known tool contribution in one table", () => {
    const names = actualTools()
      .filter((tool) => normalizePromptSnippet(tool.promptSnippet))
      .map((tool) => tool.name);
    for (const name of names) {
      expect(PI_WORK_TOOL_PROMPT_CONTRIBUTIONS[name], name).toBeDefined();
    }
  });

  it("renders the default channel byte-for-byte like the pi 1.8.0 builder pipeline", () => {
    const input = richInput();
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toBe(currentProductionPrompt(input));
  });

  it("renders the default channel in chinese byte-for-byte like the pi 1.8.0 builder pipeline", () => {
    const input = richInput({ language: "zh" });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toBe(currentProductionPrompt(input));
    expect(renderer.text).toContain("你是运行在 pi（一个 coding agent 框架）里的编码助手");
    expect(renderer.text).toContain("可能还有其他可用工具。");
    expect(renderer.text).toContain("沙箱模式：工作区可写");
    expect(renderer.text).toContain("项目专属指令与准则");
    expect(renderer.text).toContain("下面的 skills 针对特定任务提供专门指令。");
    expect(renderer.text).not.toContain("snippet");
  });

  it("orders and labels the default segments", () => {
    const input = richInput({ subagentProfiles: [{ name: "explorer", description: "Explore" }] });
    const segmentIds = renderSystemPrompt(input).segments.map((segment) => segment.id);
    expect(segmentIds).toEqual([
      "base",
      "available-tools",
      "guidelines",
      "pi-docs",
      "role",
      "append-system",
      "sandbox",
      "session-tools",
      "memory",
      "visual-replies",
      "agents:/repo/AGENTS.md",
      "agents:/repo/app/AGENTS.md",
      "skills",
      "cwd",
    ]);
    const agents = renderSystemPrompt(input).segments.filter((segment) => segment.id.startsWith("agents:"));
    expect(agents[0]).toMatchObject({ labelKey: "/repo/AGENTS.md", mono: true });
  });

  it("renders conditional rules, deduplication and the empty tool list like pi", () => {
    const cases: SystemPromptRenderInput[] = [
      richInput({ tools: ["bash"] }),
      richInput({ tools: ["powershell"] }),
      richInput({ tools: ["bash", "powershell"] }),
      richInput({ tools: ["bash", "grep"] }),
      richInput({ tools: [], skills: [], contextFiles: [], appendBase: [], memoryBlock: null, visualReplies: false }),
      richInput({ promptGuidelines: ["Be concise in your responses", "  Custom extra guideline  "] }),
      richInput({ tools: ["read", "mystery_tool"] }),
    ];
    for (const input of cases) {
      expect(renderSystemPrompt(input).text).toBe(currentProductionPrompt(input));
    }
    expect(renderSystemPrompt(richInput({ tools: [] })).text).toContain(
      "<tools>\n(none)\n\nAdditional tools may be available.\n</tools>",
    );
    expect(
      renderSystemPrompt(richInput({ tools: ["bash"] })).segments.find((s) => s.id === "guidelines")?.text,
    ).toContain("Use bash for file operations like ls, rg, find");
    expect(
      renderSystemPrompt(richInput({ tools: ["bash", "powershell"] })).segments.find((s) => s.id === "guidelines")
        ?.text,
    ).toContain("Use bash or PowerShell for file operations like listing, searching, and finding files");
    expect(renderSystemPrompt(richInput({ tools: ["read", "mystery_tool"] })).text).not.toContain("mystery_tool");
  });

  it("formats skills with reader selection, manual filtering and XML escaping", () => {
    const withRead = renderSystemPrompt(richInput({ tools: ["read"] }));
    expect(withRead.text).toContain("<skills>");
    expect(withRead.text).toContain("Use the read tool to load a skill's file");
    expect(withRead.text).toContain(
      "<description>Review &lt;changes&gt; &amp; report &quot;findings&quot;</description>",
    );
    expect(withRead.text).not.toContain("<name>manual</name>");

    const withBash = renderSystemPrompt(richInput({ tools: ["bash"] }));
    expect(withBash.text).toContain("Use bash to load a skill's file");

    const noReader = renderSystemPrompt(richInput({ tools: ["edit"] }));
    expect(noReader.text).not.toContain("<skills>");
    expect(renderSystemPrompt(richInput({ tools: ["edit"] })).text).toBe(
      currentProductionPrompt(richInput({ tools: ["edit"] })),
    );

    const hiddenReader = richInput({ tools: ["read", "edit"], hiddenTools: ["read"] });
    expect(renderSystemPrompt(hiddenReader).text).toBe(currentProductionPrompt(hiddenReader));
    expect(renderSystemPrompt(hiddenReader).text).toContain(
      "Load a skill's file when the task matches its description.",
    );

    const onlyManual = renderSystemPrompt(richInput({ skills: [SKILLS[1]] }));
    expect(onlyManual.text).not.toContain("<skills>");
  });

  it("normalizes windows cwd separators", () => {
    const input = richInput({ cwd: "C:\\Users\\me\\project" });
    expect(renderSystemPrompt(input).text).toBe(currentProductionPrompt(input));
    expect(renderSystemPrompt(input).text).toContain("<cwd>\nC:/Users/me/project\n</cwd>");
  });

  it("strips the pi docs section when pi docs are disabled", () => {
    const input = richInput({ piDocsEnabled: false });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toBe(currentProductionPrompt(input));
    expect(renderer.text).not.toContain("<docs>");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("pi-docs");
  });

  it("keeps the session tools block with the configured subagent catalog", () => {
    const input = richInput({
      tools: ["read", "ask_user_questions", "subagent"],
      subagentProfiles: [
        { name: "explorer", description: "Explore the repo" },
        { name: "reviewer", description: "Review code" },
      ],
      skills: [],
      contextFiles: [],
      memoryBlock: null,
      visualReplies: false,
    });
    const renderer = renderSystemPrompt(input);
    const sessionTools = renderer.segments.find((segment) => segment.id === "session-tools")?.text;
    expect(sessionTools).toBe(
      [
        ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
        buildSubagentSystemPromptBlock([
          { name: "explorer", description: "Explore the repo" },
          { name: "reviewer", description: "Review code" },
        ]),
      ].join("\n\n"),
    );
    expect(renderer.text).toContain("`explorer`: Explore the repo");
  });
});

describe("owned system prompt renderer: prefix channel parity", () => {
  it("renders the prefix channel byte-for-byte like the current pipeline", () => {
    const input = richInput({
      channel: "prefix",
      prefix: "PREFIX LINE",
      language: "en",
    });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toBe(currentProductionPrompt(input));
    expect(renderer.text.startsWith("PREFIX LINE\n\n")).toBe(true);
    expect(renderer.text).not.toContain("<skills>");
    expect(renderer.text).not.toContain("<session-tools>");
    expect(renderer.segments[0]).toMatchObject({ id: "prefix", labelKey: "System prompt prefix", text: "PREFIX LINE" });
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("skills");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("append-system");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("session-tools");
  });

  it("renders the prefix channel in chinese and with stripped default sections", () => {
    for (const overrides of [
      { language: "zh" as const },
      { stripDefaultSections: true },
      { language: "zh" as const, stripDefaultSections: true },
    ]) {
      const input = richInput({ channel: "prefix", prefix: "PREFIX LINE", ...overrides });
      expect(renderSystemPrompt(input).text).toBe(currentProductionPrompt(input));
    }
    const stripped = renderSystemPrompt(
      richInput({ channel: "prefix", prefix: "PREFIX LINE", stripDefaultSections: true }),
    );
    expect(stripped.text).not.toContain("<docs>");
    expect(stripped.text).toContain("Current working directory: /work/project");
  });

  it("keeps memory and visual replies on the prefix channel", () => {
    const input = richInput({ channel: "prefix", prefix: "PREFIX LINE" });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toContain("<memory>");
    expect(renderer.text).toContain("## Visual replies (pi_work_ui)");
    expect(renderer.text).toBe(currentProductionPrompt(input));
  });
});

describe("owned system prompt renderer: override channel parity", () => {
  it("replaces the initial segments and keeps the pi-work blocks after the override text", () => {
    const input = richInput({
      channel: "override",
      overrideText: "USER OVERRIDE BODY",
      memoryBlock: MEMORY_BLOCK,
      visualReplies: true,
      language: "en",
    });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toBe(currentProductionPrompt(input));
    expect(renderer.segments.map((segment) => segment.id)).toEqual([
      "role",
      "override",
      "sandbox",
      "memory",
      "visual-replies",
    ]);
    expect(renderer.text).toBe(
      [
        PI_WORK_ROLE_PROMPT_BLOCK,
        "USER OVERRIDE BODY",
        composeAppendSandboxSegment(input.sandboxPolicy),
        MEMORY_BLOCK,
        PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
      ].join("\n\n"),
    );
    expect(renderer.text).not.toContain("<tools>");
    expect(renderer.text).not.toContain("<cwd>");
    expect(renderer.text).not.toContain("<skills>");
    expect(renderer.text).not.toContain("APPEND_SYSTEM user content");
  });

  it("renders the override channel in chinese byte-for-byte like the current pipeline", () => {
    const input = richInput({ channel: "override", overrideText: "USER OVERRIDE BODY", language: "zh" });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toBe(currentProductionPrompt(input));
    expect(renderer.text).toContain("角色：");
    expect(renderer.text).toContain("USER OVERRIDE BODY");
    expect(renderer.text).toContain("沙箱模式：工作区可写");
    expect(renderer.text).not.toContain("Sandbox mode: workspace-write");
  });

  it("uses the read-only and full-access sandbox wording on the override channel", () => {
    for (const mode of ["read-only", "full-access"] as const) {
      const input = richInput({
        channel: "override",
        overrideText: "USER OVERRIDE BODY",
        sandboxPolicy: sandboxPolicyIn(mode),
        visualReplies: false,
        memoryBlock: null,
      });
      const renderer = renderSystemPrompt(input);
      expect(renderer.text).toBe(currentProductionPrompt(input));
    }
    expect(
      renderSystemPrompt(
        richInput({
          channel: "override",
          overrideText: "USER OVERRIDE BODY",
          sandboxPolicy: sandboxPolicyIn("full-access"),
          visualReplies: false,
          memoryBlock: null,
        }),
      ).text,
    ).toContain("Sandbox mode: full-access. You can write to any directory.");
  });
});

describe("owned system prompt renderer: injections placeholder", () => {
  it("appends injection segments after the declarative segments without translating them", () => {
    for (const channel of ["default", "prefix", "override"] as const) {
      const input = richInput({
        channel,
        prefix: channel === "prefix" ? "PREFIX LINE" : null,
        overrideText: channel === "override" ? "USER OVERRIDE BODY" : null,
        language: "zh",
        injections: [
          { id: "note one", text: "Be concise in your responses", labelKey: "Injected note" },
          { id: "tool_hint", text: "Second injection" },
        ],
      });
      const renderer = renderSystemPrompt(input);
      expect(renderer.segments.slice(-2).map((segment) => segment.id)).toEqual(["note one", "tool_hint"]);
      expect(renderer.segments[renderer.segments.length - 2]).toMatchObject({
        id: "note one",
        labelKey: "Injected note",
        text: "Be concise in your responses",
      });
      expect(renderer.text).toContain(
        "<injected_note_one>\nBe concise in your responses\n</injected_note_one>\n\n<injected_tool_hint>\nSecond injection\n</injected_tool_hint>",
      );
      expect(renderer.text.endsWith("<injected_tool_hint>\nSecond injection\n</injected_tool_hint>")).toBe(true);
    }
  });
});

describe("owned system prompt renderer: project rules loading parity", () => {
  it("loads global and ancestor rules with the candidate precedence", () => {
    const root = tempDir("pi-work-context-");
    const agentDir = join(root, "agent");
    const repo = join(root, "repo");
    const nested = join(repo, "packages", "app");
    mkdirSync(agentDir, { recursive: true });
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(agentDir, "AGENTS.md"), "global rules");
    writeFileSync(join(repo, "AGENTS.md"), "repo rules");
    writeFileSync(join(repo, "CLAUDE.md"), "repo claude");
    writeFileSync(join(nested, "AGENTS.override.md"), "nested override");
    writeFileSync(join(nested, "AGENTS.md"), "nested rules");

    const own = loadProjectContextFiles({ cwd: nested, agentDir });
    const pi = piLoadProjectContextFiles({ cwd: nested, agentDir });

    expect(own).toEqual(pi);
    expect(own.map((file) => file.content)).toEqual(["global rules", "repo rules", "nested override"]);
  });

  it("lets a linked worktree's context file shadow the main repo's same-named file", () => {
    const root = realpathSync(tempDir("pi-work-worktree-"));
    const main = join(root, "main");
    const worktree = join(main, "wt");
    const nested = join(worktree, "sub");
    mkdirSync(join(main, ".git", "worktrees", "wt"), { recursive: true });
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(main, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(main, ".git", "worktrees", "wt", "HEAD"), "ref: refs/heads/feat\n");
    writeFileSync(join(main, ".git", "worktrees", "wt", "commondir"), "../..\n");
    writeFileSync(join(worktree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "wt")}\n`);
    writeFileSync(join(main, "AGENTS.md"), "main rules");
    writeFileSync(join(worktree, "AGENTS.md"), "worktree rules");
    const agentDir = join(root, "agent");
    mkdirSync(agentDir, { recursive: true });

    const own = loadProjectContextFiles({ cwd: nested, agentDir });
    const pi = piLoadProjectContextFiles({ cwd: nested, agentDir });

    expect(own).toEqual(pi);
    expect(own.map((file) => file.content)).toEqual(["worktree rules"]);
  });

  it("uses git worktrees on real repositories too", () => {
    const root = realpathSync(tempDir("pi-work-real-worktree-"));
    const main = join(root, "main");
    const worktree = join(root, "wt");
    mkdirSync(main, { recursive: true });
    execFileSync("git", ["init", "-q", main]);
    writeFileSync(join(main, "AGENTS.md"), "main rules");
    execFileSync("git", ["-C", main, "add", "AGENTS.md"]);
    execFileSync("git", ["-C", main, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"]);
    execFileSync("git", ["-C", main, "worktree", "add", "-q", "-b", "wt-branch", worktree]);
    writeFileSync(join(worktree, "AGENTS.md"), "worktree rules");
    const agentDir = join(root, "agent");
    mkdirSync(agentDir, { recursive: true });

    const own = loadProjectContextFiles({ cwd: worktree, agentDir });
    const pi = piLoadProjectContextFiles({ cwd: worktree, agentDir });

    expect(own).toEqual(pi);
    expect(own.map((file) => file.content)).toEqual(["worktree rules"]);
  });
});
