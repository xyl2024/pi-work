import {
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildAskUserQuestionsTool } from "@/lib/server/ask-user-questions-tool";
import { builtinExtensionToolDefinitions } from "@/lib/server/builtin-extensions";
import { celebrateTool } from "@/lib/server/celebrate-tool";
import { composeAppendSandboxSegment } from "@/lib/server/sandbox/prompt-segment";
import { createPiWorkEditTool, createPiWorkReadTool, createPiWorkWriteTool } from "@/lib/server/pi-work-fs-tools";
import { piWorkUiTool } from "@/lib/server/pi-work-ui-tool";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { loadProjectContextFiles } from "@/lib/server/system-prompt/project-context";
import { renderSystemPrompt, type SystemPromptRenderInput } from "@/lib/server/system-prompt/renderer";
import {
  PI_WORK_TOOL_PROMPT_CONTRIBUTIONS,
  PI_TRANSCRIPT_SOURCE,
  toolPromptContribution,
} from "@/lib/server/system-prompt/tool-contributions";
import { piWorkTools } from "@/lib/server/self-tools/pi-work-tools";
import { subagentTool, subagentToolGuidelines } from "@/lib/server/subagent-tool";
import { createWaitCommandTool } from "@/lib/server/wait-command-tool";
import { webFetchTool, webSearchTool } from "@/lib/server/web-tools";
import { PI_WORK_UI_TOOL_GUIDELINES } from "@/lib/shared/pi-work-ui-tool-types";
import { ASK_USER_QUESTIONS_TOOL_GUIDELINES } from "@/lib/shared/ask-user-questions-tool-types";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { sandboxPolicyIn } from "./system-prompt-context";

function normalizePromptSnippet(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const oneLine = text
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return oneLine.length > 0 ? oneLine : undefined;
}

function normalizePromptGuidelines(guidelines: readonly string[] | undefined): string[] {
  const unique = new Set<string>();
  for (const guideline of guidelines ?? []) {
    const normalized = guideline.trim();
    if (normalized.length > 0) unique.add(normalized);
  }
  return [...unique];
}

const created: string[] = [];
const previousAppRoot = process.env.PI_WORK_APP_ROOT;

beforeAll(() => {
  process.env.PI_WORK_APP_ROOT = "/opt/pi-work";
});

afterAll(() => {
  if (previousAppRoot === undefined) delete process.env.PI_WORK_APP_ROOT;
  else process.env.PI_WORK_APP_ROOT = previousAppRoot;
});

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

describe("owned system prompt renderer: fixed snapshots and transcript data", () => {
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

  it("ignores on-demand tools so loading them never changes the rendered prompt", () => {
    const base = renderSystemPrompt(richInput({ tools: ["read", "bash", "ask_user_questions"] }));
    const loaded = renderSystemPrompt(
      richInput({
        tools: ["read", "bash", "ask_user_questions", "web_search", "pi_work_ui", "mcp__notes__create"],
      }),
    );

    expect(loaded.text).toBe(base.text);
    expect(loaded.segments).toEqual(base.segments);
    expect(loaded.text).not.toContain("web_search");
    expect(loaded.text).not.toContain("pi_work_ui");
  });

  it("lists every known tool contribution in one table", () => {
    const names = actualTools()
      .filter((tool) => normalizePromptSnippet(tool.promptSnippet))
      .map((tool) => tool.name);
    for (const name of names) {
      expect(PI_WORK_TOOL_PROMPT_CONTRIBUTIONS[name], name).toBeDefined();
    }
  });

  it("renders the default channel exactly", () => {
    const input = richInput();
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toMatchSnapshot();
  });

  it("renders the default channel in chinese exactly", () => {
    const input = richInput({ language: "zh" });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toMatchSnapshot();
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
      "memory",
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
      expect(renderSystemPrompt(input).text).toMatchSnapshot();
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
    expect(renderSystemPrompt(richInput({ tools: ["edit"] })).text).toMatchSnapshot();

    const hiddenReader = richInput({ tools: ["read", "edit"], hiddenTools: ["read"] });
    expect(renderSystemPrompt(hiddenReader).text).toMatchSnapshot();
    expect(renderSystemPrompt(hiddenReader).text).toContain(
      "Load a skill's file when the task matches its description.",
    );

    const onlyManual = renderSystemPrompt(richInput({ skills: [SKILLS[1]] }));
    expect(onlyManual.text).not.toContain("<skills>");
  });

  it("normalizes windows cwd separators", () => {
    const input = richInput({ cwd: "C:\\Users\\me\\project" });
    expect(renderSystemPrompt(input).text).toMatchSnapshot();
    expect(renderSystemPrompt(input).text).toContain("<cwd>\nC:/Users/me/project\n</cwd>");
  });

  it("strips the pi docs section when pi docs are disabled", () => {
    const input = richInput({ piDocsEnabled: false });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toMatchSnapshot();
    expect(renderer.text).not.toContain("<docs>");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("pi-docs");
  });

  it("lists tool guidelines and the configured subagent catalog under their own tool entries", () => {
    const profiles = [
      { name: "explorer", description: "Explore the repo" },
      { name: "reviewer", description: "Review code" },
    ];
    const input = richInput({
      tools: ["read", "ask_user_questions", "subagent"],
      subagentProfiles: profiles,
      skills: [],
      contextFiles: [],
      memoryBlock: null,
      visualReplies: false,
    });
    const renderer = renderSystemPrompt(input);
    const tools = renderer.segments.find((segment) => segment.id === "available-tools")?.text;
    const subagentGuidelines = subagentToolGuidelines(profiles);
    expect(tools).toBe(
      [
        "## read",
        "",
        "Read file contents",
        "",
        "- Use read to examine files instead of cat or sed.",
        "",
        "## ask_user_questions",
        "",
        "Ask the user structured multiple-choice questions; your turn ends at the questions.",
        "",
        ...ASK_USER_QUESTIONS_TOOL_GUIDELINES.map((guideline) => `- ${guideline}`),
        "",
        "## subagent",
        "",
        "Delegate a focused task to a specialized subagent, then observe, continue or cancel it.",
        "",
        `- ${subagentGuidelines[0]}`,
        "- `subagent_name` selects one of the configured subagents:",
        "  - `explorer`: Explore the repo",
        "  - `reviewer`: Review code",
        ...subagentGuidelines.slice(2).map((guideline) => `- ${guideline}`),
        "",
        "Additional tools may be available.",
      ].join("\n"),
    );
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("session-tools");
    expect(renderer.text).toContain("`explorer`: Explore the repo");
  });

  it("lists a tool without guidelines as only its snippet line", () => {
    const input = richInput({
      tools: ["wait_command", "tool_search"],
      skills: [],
      contextFiles: [],
      memoryBlock: null,
      appendBase: [],
    });
    const tools = renderSystemPrompt(input).segments.find((segment) => segment.id === "available-tools")?.text;

    expect(tools).toBe(
      [
        "## wait_command",
        "",
        "Wait for a background command to finish, read its new output and exit code, list this session's background jobs, or cancel one.",
        "",
        "## tool_search",
        "",
        "Search for tools that are not loaded yet and load the matches",
        "",
        "Additional tools may be available.",
      ].join("\n"),
    );
    expect(tools).not.toContain("\n- ");
  });

  it("omits the retired spawn_subagent name without attaching subagent guidance", () => {
    const input = richInput({
      tools: ["read", "spawn_subagent"],
      skills: [],
      contextFiles: [],
      memoryBlock: null,
      appendBase: [],
    });
    const renderer = renderSystemPrompt(input);
    const tools = renderer.segments.find((segment) => segment.id === "available-tools")?.text;

    expect(tools).toBe(
      [
        "## read",
        "",
        "Read file contents",
        "",
        "- Use read to examine files instead of cat or sed.",
        "",
        "Additional tools may be available.",
      ].join("\n"),
    );
    expect(renderer.text).not.toContain("spawn_subagent");
    expect(renderer.text).not.toContain("subagent_name");
  });

  it("keeps the rules section to non-tool-level rules", () => {
    const input = richInput({
      tools: ["read", "bash", "write", "edit", "ask_user_questions", "pi_work_ui"],
      promptGuidelines: ["Keep answers scoped to the request"],
      skills: [],
      contextFiles: [],
      memoryBlock: null,
      appendBase: [],
    });
    const rules = renderSystemPrompt(input).segments.find((segment) => segment.id === "guidelines")?.text;

    expect(rules).toBe(
      [
        "- Use bash for file operations like ls, rg, find",
        "- Keep answers scoped to the request",
        "- Be concise in your responses",
        "- Show file paths clearly when working with files",
      ].join("\n"),
    );
    expect(rules).not.toContain("Use read to examine files");
    expect(rules).not.toContain("Use ask_user_questions when you need a decision");
    expect(rules).not.toContain("Call pi_work_ui list once");
  });
});

describe("owned system prompt renderer: prefix channel", () => {
  it("renders the prefix channel exactly", () => {
    const input = richInput({
      channel: "prefix",
      prefix: "PREFIX LINE",
      language: "en",
    });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toMatchSnapshot();
    expect(renderer.text.startsWith("PREFIX LINE\n\n")).toBe(true);
    expect(renderer.text).not.toContain("<skills>");
    expect(renderer.text).not.toContain("<session-tools>");
    expect(renderer.segments[0]).toMatchObject({ id: "prefix", labelKey: "System prompt prefix", text: "PREFIX LINE" });
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("skills");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("append-system");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("session-tools");
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("visual-replies");
    expect(renderer.segments.find((segment) => segment.id === "available-tools")?.text).toContain(
      "Use ask_user_questions when you need a decision from the user before continuing.",
    );
  });

  it("renders the prefix channel in chinese and with stripped default sections", () => {
    for (const overrides of [
      { language: "zh" as const },
      { stripDefaultSections: true },
      { language: "zh" as const, stripDefaultSections: true },
    ]) {
      const input = richInput({ channel: "prefix", prefix: "PREFIX LINE", ...overrides });
      expect(renderSystemPrompt(input).text).toMatchSnapshot();
    }
    const stripped = renderSystemPrompt(
      richInput({ channel: "prefix", prefix: "PREFIX LINE", stripDefaultSections: true }),
    );
    expect(stripped.text).not.toContain("<docs>");
    expect(stripped.text).toContain("Current working directory: /work/project");
  });

  it("keeps memory on the prefix channel and leaves on-demand visual reply guidance out of the tools section", () => {
    const input = richInput({ channel: "prefix", prefix: "PREFIX LINE" });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toContain("<memory>");
    const tools = renderer.segments.find((segment) => segment.id === "available-tools")?.text;
    expect(tools).toContain("Use ask_user_questions when you need a decision from the user before continuing.");
    expect(tools).not.toContain(PI_WORK_UI_TOOL_GUIDELINES[0]);
    expect(tools).not.toContain(PI_WORK_UI_TOOL_GUIDELINES[3]);
    expect(renderer.segments.map((segment) => segment.id)).not.toContain("visual-replies");
    expect(renderer.text).toMatchSnapshot();
  });
});

describe("owned system prompt renderer: override channel", () => {
  it("replaces the initial segments and keeps the pi-work blocks after the override text", () => {
    const input = richInput({
      channel: "override",
      overrideText: "USER OVERRIDE BODY",
      memoryBlock: MEMORY_BLOCK,
      visualReplies: true,
      language: "en",
    });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toMatchSnapshot();
    expect(renderer.segments.map((segment) => segment.id)).toEqual(["role", "override", "sandbox", "memory"]);
    expect(renderer.text).toBe(
      [
        PI_WORK_ROLE_PROMPT_BLOCK,
        "USER OVERRIDE BODY",
        composeAppendSandboxSegment(input.sandboxPolicy),
        MEMORY_BLOCK,
      ].join("\n\n"),
    );
    expect(renderer.text).not.toContain(PI_WORK_UI_TOOL_GUIDELINES[0]);
    expect(renderer.text).not.toContain("<tools>");
    expect(renderer.text).not.toContain("<cwd>");
    expect(renderer.text).not.toContain("<skills>");
    expect(renderer.text).not.toContain("APPEND_SYSTEM user content");
  });

  it("renders the override channel in chinese exactly", () => {
    const input = richInput({ channel: "override", overrideText: "USER OVERRIDE BODY", language: "zh" });
    const renderer = renderSystemPrompt(input);
    expect(renderer.text).toMatchSnapshot();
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
      expect(renderer.text).toMatchSnapshot();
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
          { id: "note one", text: "Be concise in your responses", label: "Injected note" },
          { id: "tool_hint", text: "Second injection" },
        ],
      });
      const renderer = renderSystemPrompt(input);
      expect(renderer.segments.slice(-2).map((segment) => segment.id)).toEqual(["note one", "tool_hint"]);
      expect(renderer.segments[renderer.segments.length - 2]).toMatchObject({
        id: "note one",
        label: "Injected note",
        text: "Be concise in your responses",
      });
      expect(renderer.text).toContain(
        "<injected_note_one>\nBe concise in your responses\n</injected_note_one>\n\n<injected_tool_hint>\nSecond injection\n</injected_tool_hint>",
      );
      expect(renderer.text.endsWith("<injected_tool_hint>\nSecond injection\n</injected_tool_hint>")).toBe(true);
    }
  });
});

describe("owned system prompt renderer: project rules loading", () => {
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

    expect(own.map((file) => file.content)).toEqual(["worktree rules"]);
  });
});
