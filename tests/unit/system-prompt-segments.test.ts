import { describe, expect, it } from "vitest";
import { contextRowLabel } from "@/components/chat/context-composition-label";
import {
  buildSystemPromptSnapshot,
  diffSystemPromptSnapshotSegments,
  diffSystemPromptSnapshots,
  dropSystemPromptSection,
  listSystemPromptSegments,
  splitBaseBlocks,
  splitSystemPrompt,
  splitSystemPromptLeaves,
  stripDefaultSystemPromptSections,
} from "@/lib/shared/system-prompt-segments";

const PREAMBLE =
  "You are an expert coding assistant operating inside pi, a coding agent harness. You help users by reading files, executing commands, editing code, and writing new files.";

const TOOLS = `<tools>
- read: Read the contents of a file
- bash: Execute a bash command

In addition to the tools above, you may have access to other custom tools depending on the project.
</tools>`;

const RULES = `<rules>
- Be concise in your responses
</rules>`;

const DOCS = `<docs>
Pi documentation (read only when the user asks about pi itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: /pi/README.md
- Always read pi .md files completely and follow links to related docs (e.g., tui.md for TUI API details)
</docs>`;

const ADDENDUM = `<addendum>
APPENDED SYSTEM PROMPT
</addendum>`;

const PROJECT_CONTEXT = `<project_context>
Project-specific instructions and guidelines:

<project_instructions path="/repo/AGENTS.md">
# AGENTS.md

Be careful.
</project_instructions>

<project_instructions path="/repo/packages/app/AGENTS.md">
# Package rules
</project_instructions>
</project_context>`;

const SKILLS = `<skills>
The following skills provide specialized instructions for specific tasks.
Use the read tool to load a skill's file when the task matches its description.
When a skill file references a relative path, resolve it against the skill directory (parent of SKILL.md / dirname of the path) and use that absolute path in tool commands.

<available_skills>
  <skill>
    <name>playwright-cli</name>
    <description>Automate browser interactions.</description>
    <location>/home/me/.pi/agent/skills/playwright-cli/SKILL.md</location>
  </skill>
</available_skills>
</skills>`;

const CWD = `<cwd>
/repo
</cwd>`;

const FULL = [PREAMBLE, TOOLS, RULES, DOCS, ADDENDUM, PROJECT_CONTEXT, SKILLS, CWD].join("\n\n");

function expectTiling(spans: Array<{ start: number; end: number }>, length: number) {
  expect(spans[0].start).toBe(0);
  expect(spans[spans.length - 1].end).toBe(length);
  for (let i = 0; i < spans.length; i++) {
    expect(spans[i].end).toBeGreaterThan(spans[i].start);
    if (i > 0) {
      expect(spans[i].start).toBe(spans[i - 1].end);
    }
  }
}

function expectShiftedTiling(spans: Array<{ start: number; end: number }>, from: number, to: number) {
  expect(spans[0].start).toBe(from);
  expect(spans[spans.length - 1].end).toBe(to);
  for (let i = 0; i < spans.length; i++) {
    expect(spans[i].end).toBeGreaterThan(spans[i].start);
    if (i > 0) expect(spans[i].start).toBe(spans[i - 1].end);
  }
}

describe("splitSystemPrompt", () => {
  it("tiles the whole prompt with base and agents slices", () => {
    const segments = splitSystemPrompt(FULL);

    expectTiling(segments, FULL.length);
    expect(segments.map((segment) => segment.kind)).toEqual(["base", "agents", "base", "agents", "base"]);
    expect(segments.map((segment) => FULL.slice(segment.start, segment.end)).join("")).toBe(FULL);
  });

  it("keeps the agents display text while its offsets cover the wrapper tags", () => {
    const agents = splitSystemPrompt(FULL).find(
      (segment) => segment.kind === "agents" && segment.path === "/repo/AGENTS.md",
    );
    expect(agents).toBeDefined();
    if (!agents || agents.kind !== "agents") throw new Error("expected an agents segment");

    expect(agents.text).toBe("# AGENTS.md\n\nBe careful.");
    expect(FULL.slice(agents.start, agents.end)).toBe(
      '<project_instructions path="/repo/AGENTS.md">\n# AGENTS.md\n\nBe careful.\n</project_instructions>',
    );
  });

  it("leaves the <project_context> wrapper out of the base slices", () => {
    const base = splitSystemPrompt(FULL)
      .filter((segment) => segment.kind === "base")
      .map((segment) => FULL.slice(segment.start, segment.end))
      .join("");

    expect(base).toContain("<project_context>\n");
    expect(base).toContain("\n</project_context>");
    const displayed = splitBaseBlocks(base)
      .map((block) => block.text)
      .join("");
    expect(displayed).not.toContain("project_context");
    expect(displayed).toContain("Project-specific instructions and guidelines:");
  });

  it("covers a prompt with no project instructions in a single base slice", () => {
    const prompt = `${PREAMBLE}\n\n${CWD}`;
    const segments = splitSystemPrompt(prompt);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ kind: "base", start: 0, end: prompt.length, text: prompt });
  });

  it("returns nothing for an empty prompt", () => {
    expect(splitSystemPrompt("")).toEqual([]);
  });
});

describe("splitBaseBlocks", () => {
  it("tiles its input and exposes each known anchor", () => {
    const blocks = splitBaseBlocks(FULL);

    expectTiling(blocks, FULL.length);
    const anchors = blocks.map((block) => block.anchor);
    expect(anchors).toContain("available-tools");
    expect(anchors).toContain("guidelines");
    expect(anchors).toContain("pi-docs");
    expect(anchors).toContain("append");
    expect(anchors).toContain("skills");
    expect(anchors).toContain("cwd");
    expect(blocks.map((block) => FULL.slice(block.start, block.end)).join("")).toBe(FULL);
  });

  it("strips the section scaffolding from the display text", () => {
    const blocks = splitBaseBlocks(FULL);
    const tools = blocks.find((block) => block.anchor === "available-tools")!;

    expect(tools.text).not.toContain("<tools>");
    expect(tools.text).not.toContain("</tools>");
    expect(tools.text).toContain("- read: Read the contents of a file");
    expect(FULL.slice(tools.start, tools.end).startsWith("<tools>\n")).toBe(true);
    expect(FULL.slice(tools.start, tools.end).endsWith("\n</tools>")).toBe(true);

    const cwd = blocks.find((block) => block.anchor === "cwd")!;
    expect(cwd.text).toBe("/repo");
  });

  it("offsets blocks relative to the whole system prompt when given a base offset", () => {
    const segment = splitSystemPrompt(FULL)[0];
    if (segment.kind !== "base") throw new Error("expected a base segment");

    const blocks = splitBaseBlocks(segment.text, segment.start);

    expectShiftedTiling(blocks, segment.start, segment.end);
    expect(blocks.map((block) => FULL.slice(block.start, block.end)).join("")).toBe(segment.text);
  });

  it("anchors every section the panel knows about, in prompt order", () => {
    expect(splitBaseBlocks(FULL).map((block) => block.anchor)).toEqual([
      null,
      "available-tools",
      null,
      "guidelines",
      null,
      "pi-docs",
      null,
      "append",
      null,
      "skills",
      null,
      "cwd",
    ]);
  });

  it("omits anchors the prompt does not contain", () => {
    const blocks = splitBaseBlocks("just a plain custom prompt");
    expect(blocks).toEqual([{ anchor: null, start: 0, end: 26, text: "just a plain custom prompt" }]);
  });

  it("returns no blocks for an empty prompt", () => {
    expect(splitBaseBlocks("")).toEqual([]);
  });

  it("keeps each injection section out of the base filler with its own anchor", () => {
    const prompt = `${FULL}\n\n<injected_reminder>\nINJECTED BODY\n</injected_reminder>`;
    const blocks = splitBaseBlocks(prompt);

    expectTiling(blocks, prompt.length);
    const injected = blocks.find((block) => block.anchor === "injected_reminder");
    expect(injected?.text).toBe("INJECTED BODY");
    expect(
      blocks
        .filter((block) => block.anchor === null)
        .map((block) => block.text)
        .join(""),
    ).not.toContain("INJECTED BODY");
    expect(prompt.slice(injected!.start, injected!.end)).toBe(
      "<injected_reminder>\nINJECTED BODY\n</injected_reminder>",
    );
  });
});

describe("splitSystemPromptLeaves", () => {
  it("partitions the prompt and carves skills out as its own leaf", () => {
    const leaves = splitSystemPromptLeaves(FULL);

    expectTiling(leaves, FULL.length);
    expect(leaves.map((item) => FULL.slice(item.start, item.end)).join("")).toBe(FULL);

    const skills = leaves.filter((leaf) => leaf.kind === "skills");
    expect(skills).toHaveLength(1);
    expect(skills[0].text.startsWith("The following skills provide specialized instructions")).toBe(true);
    expect(skills[0].text.endsWith("</available_skills>")).toBe(true);
  });

  it("always covers the full string, even with no skills and no project files", () => {
    const prompt = `${PREAMBLE}\n\n${CWD}`;
    const leaves = splitSystemPromptLeaves(prompt);

    expectTiling(leaves, prompt.length);
    expect(leaves.every((leaf) => leaf.kind === "base")).toBe(true);
  });

  it("returns no leaves for an empty prompt", () => {
    expect(splitSystemPromptLeaves("")).toEqual([]);
  });

  it("gives the working directory its own leaf", () => {
    const leaves = splitSystemPromptLeaves(FULL);

    expectTiling(leaves, FULL.length);
    const cwd = leaves[leaves.length - 1];
    expect(cwd.id).toBe("cwd");
    expect(cwd.text).toBe("/repo");
    expect(FULL.slice(cwd.start, cwd.end)).toBe("<cwd>\n/repo\n</cwd>");
  });

  it("keeps the skills bucket out of the system-prompt leaves' way", () => {
    const prompt = `${PREAMBLE}\n\n${SKILLS}\n\n${CWD}`;
    const leaves = splitSystemPromptLeaves(prompt);

    expectTiling(leaves, prompt.length);
    expect(leaves.filter((leaf) => leaf.kind === "skills")).toHaveLength(1);
    expect(leaves[leaves.length - 1].id).toBe("cwd");
  });

  it("gives an injection section its own leaf so it never merges into base", () => {
    const prompt = `${PREAMBLE}\n\n<injected_note_one>\nINJECTED BODY\n</injected_note_one>`;
    const leaves = splitSystemPromptLeaves(prompt);

    expectTiling(leaves, prompt.length);
    const injected = leaves.find((leaf) => leaf.id === "injected_note_one");
    expect(injected?.text).toBe("INJECTED BODY");
    expect(leaves.every((leaf) => leaf.kind === "base")).toBe(true);
  });

  it("never mistakes an AGENTS.md tail for the working directory", () => {
    const prompt = `<project_context>\n<project_instructions path="/repo/AGENTS.md">\nsee:\nCurrent working directory: /nope\n</project_instructions>\n</project_context>\n\n${CWD}`;
    const leaves = splitSystemPromptLeaves(prompt);

    expectTiling(leaves, prompt.length);
    const agents = leaves.find((leaf) => leaf.kind === "agents")!;
    expect(agents.id).toBe("agents:/repo/AGENTS.md");
    expect(agents.text).toContain("Current working directory: /nope");
    const cwd = leaves.find((leaf) => leaf.id === "cwd")!;
    expect(cwd.text).toBe("/repo");
  });
});

describe("listSystemPromptSegments", () => {
  it("names every segment of a prompt in document order", () => {
    expect(listSystemPromptSegments(FULL).map((segment) => segment.id)).toEqual([
      "base",
      "available-tools",
      "guidelines",
      "pi-docs",
      "append",
      "agents:/repo/AGENTS.md",
      "agents:/repo/packages/app/AGENTS.md",
      "skills",
      "cwd",
    ]);
  });

  it("names each segment the way the context panel does", () => {
    const identity = (key: string) => key;

    for (const segment of listSystemPromptSegments(FULL)) {
      expect(segment.labelKey).toBe(contextRowLabel(segment.id, identity).text);
      expect(segment.mono).toBe(contextRowLabel(segment.id, identity).mono);
    }
  });

  it("labels a project instructions segment by its file path", () => {
    expect(listSystemPromptSegments(FULL).find((segment) => segment.id === "agents:/repo/AGENTS.md")).toEqual({
      id: "agents:/repo/AGENTS.md",
      labelKey: "/repo/AGENTS.md",
      mono: true,
    });
  });

  it("names nothing for an empty prompt", () => {
    expect(listSystemPromptSegments("")).toEqual([]);
  });
});

describe("diffSystemPromptSnapshots", () => {
  const overridden = (body: string, addendum: string) => [body, `<addendum>\n${addendum}\n</addendum>`].join("\n\n");

  it("reports nothing when the prompt is unchanged", () => {
    expect(diffSystemPromptSnapshots(FULL, FULL)).toEqual([]);
  });

  it("reports only the segment that changed", () => {
    const moved = FULL.replace("<cwd>\n/repo\n</cwd>", "<cwd>\n/elsewhere\n</cwd>");

    expect(diffSystemPromptSnapshots(FULL, moved)).toEqual([
      { id: "cwd", labelKey: "Current working directory", mono: false, status: "updated" },
    ]);
  });

  it("reports a changed tools section without blaming its neighbours", () => {
    const fewerTools = FULL.replace("- bash: Execute a bash command\n", "");

    expect(diffSystemPromptSnapshots(FULL, fewerTools)).toEqual([
      { id: "available-tools", labelKey: "Available tools", mono: false, status: "updated" },
    ]);
  });

  it("marks a project instructions file that appeared", () => {
    const withExtraAgents = FULL.replace(
      "</project_context>",
      `<project_instructions path="/repo/packages/web/AGENTS.md">
# Web rules
</project_instructions>
</project_context>`,
    );

    expect(diffSystemPromptSnapshots(FULL, withExtraAgents)).toEqual([
      {
        id: "agents:/repo/packages/web/AGENTS.md",
        labelKey: "/repo/packages/web/AGENTS.md",
        mono: true,
        status: "added",
      },
    ]);
  });

  it("marks a project instructions file that was replaced", () => {
    const renamed = FULL.replace('path="/repo/packages/app/AGENTS.md"', 'path="/repo/packages/web/AGENTS.md"');

    expect(diffSystemPromptSnapshots(FULL, renamed)).toEqual([
      {
        id: "agents:/repo/packages/web/AGENTS.md",
        labelKey: "/repo/packages/web/AGENTS.md",
        mono: true,
        status: "added",
      },
      {
        id: "agents:/repo/packages/app/AGENTS.md",
        labelKey: "/repo/packages/app/AGENTS.md",
        mono: true,
        status: "removed",
      },
    ]);
  });

  it("stays silent when only blank lines between sections move around", () => {
    const respaced = FULL.replace("</rules>\n\n<docs>", "</rules>\n\n\n\n<docs>");

    expect(diffSystemPromptSnapshots(FULL, respaced)).toEqual([]);
  });

  it("lists every segment as added when there is no previous snapshot", () => {
    expect(diffSystemPromptSnapshots("", FULL).map((change) => [change.id, change.status])).toEqual([
      ["base", "added"],
      ["available-tools", "added"],
      ["guidelines", "added"],
      ["pi-docs", "added"],
      ["append", "added"],
      ["agents:/repo/AGENTS.md", "added"],
      ["agents:/repo/packages/app/AGENTS.md", "added"],
      ["skills", "added"],
      ["cwd", "added"],
    ]);
  });

  it("reports an overridden prompt as one whole segment instead of inventing pi sections", () => {
    const override = overridden("You are my own assistant.", "APPENDED SYSTEM PROMPT");

    expect(listSystemPromptSegments(override).map((segment) => segment.id)).toEqual(["prompt", "append"]);
    expect(diffSystemPromptSnapshots(override, overridden("You are someone else.", "APPENDED SYSTEM PROMPT"))).toEqual([
      { id: "prompt", labelKey: "System prompt", mono: false, status: "updated" },
    ]);
  });

  it("still reports the pi-work segments appended after an override on their own", () => {
    const override = overridden("You are my own assistant.", "APPENDED SYSTEM PROMPT");
    const next = overridden("You are my own assistant.", "APPENDED SYSTEM PROMPT\nSandbox mode: read-only.");

    expect(diffSystemPromptSnapshots(override, next)).toEqual([
      { id: "append", labelKey: "Append", mono: false, status: "updated" },
    ]);
  });

  it("reports the base prompt as removed and the whole override as added when the mode flips", () => {
    const override = overridden("You are my own assistant.", "APPENDED SYSTEM PROMPT");

    expect(diffSystemPromptSnapshots(FULL, override)).toEqual([
      { id: "prompt", labelKey: "System prompt", mono: false, status: "added" },
      { id: "base", labelKey: "Pi base prompt", mono: false, status: "removed" },
      { id: "available-tools", labelKey: "Available tools", mono: false, status: "removed" },
      { id: "guidelines", labelKey: "Guidelines", mono: false, status: "removed" },
      { id: "pi-docs", labelKey: "Pi documentation", mono: false, status: "removed" },
      { id: "agents:/repo/AGENTS.md", labelKey: "/repo/AGENTS.md", mono: true, status: "removed" },
      {
        id: "agents:/repo/packages/app/AGENTS.md",
        labelKey: "/repo/packages/app/AGENTS.md",
        mono: true,
        status: "removed",
      },
      { id: "skills", labelKey: "Skills", mono: false, status: "removed" },
      { id: "cwd", labelKey: "Current working directory", mono: false, status: "removed" },
    ]);
  });
});

describe("segment snapshots with structured pi-work segments", () => {
  const ROLE = "Role:\n- Your name is Pi.";
  const SANDBOX_READ_ONLY = "Sandbox mode: read-only. You can read files but cannot write.";
  const SANDBOX_FULL = "Sandbox mode: full-access. You can write to any directory.";
  const MEMORY = "<memory>\nMEMORY DIGEST\n</memory>";

  function promptWithAddendum(addendumBody: string): string {
    return [PREAMBLE, TOOLS, RULES, DOCS, `<addendum>\n${addendumBody}\n</addendum>`, CWD].join("\n\n");
  }

  it("carves pi-work segments out of the addendum next to the pi preset segments", () => {
    const prompt = promptWithAddendum([ROLE, SANDBOX_READ_ONLY, MEMORY].join("\n\n"));

    expect(
      listSystemPromptSegments(prompt, [
        { id: "role", text: ROLE },
        { id: "sandbox", text: SANDBOX_READ_ONLY },
        { id: "memory", text: MEMORY },
      ]).map((segment) => segment.id),
    ).toEqual(["base", "available-tools", "guidelines", "pi-docs", "role", "sandbox", "memory", "cwd"]);
  });

  it("reports only the sandbox segment when the sandbox policy changes", () => {
    const before = promptWithAddendum([ROLE, SANDBOX_READ_ONLY].join("\n\n"));
    const after = promptWithAddendum([ROLE, SANDBOX_FULL].join("\n\n"));

    expect(
      diffSystemPromptSnapshotSegments(
        buildSystemPromptSnapshot(before, [
          { id: "role", text: ROLE },
          { id: "sandbox", text: SANDBOX_READ_ONLY },
        ]),
        buildSystemPromptSnapshot(after, [
          { id: "role", text: ROLE },
          { id: "sandbox", text: SANDBOX_FULL },
        ]),
      ),
    ).toEqual([{ id: "sandbox", labelKey: "Sandbox", mono: false, status: "updated" }]);
  });

  it("carves a translated pi-work segment by its translated text", () => {
    const translatedRole = "角色：\n- 你的名字是 Pi。";
    const translatedSandbox = "沙箱模式：只读。你可以读取文件，但不能写入。";
    const prompt = promptWithAddendum([translatedRole, translatedSandbox].join("\n\n"));

    expect(
      listSystemPromptSegments(prompt, [
        { id: "role", text: translatedRole },
        { id: "sandbox", text: translatedSandbox },
      ]).map((segment) => segment.id),
    ).toContain("sandbox");
    expect(listSystemPromptSegments(prompt, [{ id: "role", text: translatedRole }]).map((s) => s.id)).toContain("role");
  });

  it("reports the override body as the override segment instead of inventing pi sections", () => {
    const overridePrompt = [ROLE, "USER OVERRIDE BODY", SANDBOX_READ_ONLY].join("\n\n");
    const structured = [
      { id: "role", text: ROLE },
      { id: "override", text: "USER OVERRIDE BODY" },
      { id: "sandbox", text: SANDBOX_READ_ONLY },
    ];

    expect(listSystemPromptSegments(overridePrompt, structured).map((segment) => segment.id)).toEqual([
      "role",
      "override",
      "sandbox",
    ]);

    const nextPrompt = [ROLE, "ANOTHER OVERRIDE BODY", SANDBOX_READ_ONLY].join("\n\n");
    expect(
      diffSystemPromptSnapshotSegments(
        buildSystemPromptSnapshot(overridePrompt, structured),
        buildSystemPromptSnapshot(nextPrompt, [
          { id: "role", text: ROLE },
          { id: "override", text: "ANOTHER OVERRIDE BODY" },
          { id: "sandbox", text: SANDBOX_READ_ONLY },
        ]),
      ),
    ).toEqual([{ id: "override", labelKey: "Override content", mono: false, status: "updated" }]);
  });

  it("ignores structured segments that are not in the final prompt", () => {
    const prompt = promptWithAddendum(ROLE);
    const ids = listSystemPromptSegments(prompt, [
      { id: "role", text: ROLE },
      { id: "sandbox", text: SANDBOX_READ_ONLY },
    ]).map((segment) => segment.id);

    expect(ids).toContain("role");
    expect(ids).not.toContain("sandbox");
  });
});

describe("prompt section rewriting", () => {
  it("drops a section with its tags and the blank lines around it", () => {
    const stripped = dropSystemPromptSection(FULL, "docs");

    expect(stripped).not.toContain("<docs>");
    expect(stripped).not.toContain("Pi documentation");
    expect(stripped).toContain("<rules>\n- Be concise in your responses\n</rules>");
    expect(stripped).toContain("<addendum>\nAPPENDED SYSTEM PROMPT\n</addendum>");
    expect(stripped).not.toContain("\n\n\n\n");
  });

  it("leaves a prompt without the section untouched", () => {
    const prompt = `${PREAMBLE}\n\n${CWD}`;
    expect(dropSystemPromptSection(prompt, "docs")).toBe(prompt);
  });

  it("flattens the prompt for a specialized subagent", () => {
    const flat = stripDefaultSystemPromptSections(FULL);

    expect(flat).not.toContain("You are an expert coding assistant");
    expect(flat).not.toContain("In addition to the tools above");
    expect(flat).not.toContain("Pi documentation");
    for (const name of ["tools", "rules", "docs", "addendum", "project_context", "skills", "cwd"]) {
      expect(flat).not.toContain(`<${name}>`);
      expect(flat).not.toContain(`</${name}>`);
    }
    expect(flat).toContain("Available tools:\n- read: Read the contents of a file");
    expect(flat).toContain("Guidelines:\n- Be concise in your responses");
    expect(flat).toContain("Current working directory: /repo");
    expect(flat).toContain("APPENDED SYSTEM PROMPT");
    expect(flat).toContain("# AGENTS.md");
  });
});
