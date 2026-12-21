import { getCurrentSystemPrompt, getCurrentTools, type Tool } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { renderRequestSystemPrompt, type SystemPromptRequestSnapshot } from "@/lib/server/system-prompt/request";
import { projectSystemPromptMessages } from "@/lib/server/system-prompt/projection";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { PI_WORK_UI_TOOL_GUIDELINES } from "@/lib/shared/pi-work-ui-tool-types";
import { sandboxPolicyIn } from "./system-prompt-context";

const READ_TOOL: Tool = {
  name: "read",
  description: "Read a file",
  parameters: { type: "object", properties: {}, required: [] },
};

const BASH_TOOL: Tool = {
  name: "bash",
  description: "Run a command",
  parameters: { type: "object", properties: {}, required: [] },
};

const SKILLS = [
  {
    name: "code-review",
    description: "Review changes",
    filePath: "/skills/code-review/SKILL.md",
  },
];

const CONTEXT_FILES = [{ path: "/repo/AGENTS.md", content: "# Rules" }];

function snapshot(overrides: Partial<SystemPromptRequestSnapshot> = {}): SystemPromptRequestSnapshot {
  return {
    cwd: "/work/project",
    toolNames: ["read", "bash", "pi_work_ui"],
    skills: SKILLS,
    contextFiles: CONTEXT_FILES,
    sandboxPolicy: sandboxPolicyIn("read-only"),
    memoryBlock: "<memory>\nfrozen digest\n</memory>",
    visualReplies: true,
    language: "en" as const,
    piDocsEnabled: true,
    appendBase: ["APPEND_SYSTEM user content"],
    hidePromptWhenNoTools: true,
    ...overrides,
  };
}

function piBuilderHead(tools: Tool[]) {
  return {
    role: "system",
    content: "",
    sections: {
      preamble: "pi builder preamble",
      tools: "old pi tools",
      rules: "old pi rules",
    },
    toolsAdded: tools,
    timestamp: 100,
  };
}

function userMessage(text: string) {
  return { role: "user", content: [{ type: "text", text }], timestamp: 200 };
}

describe("request prompt rendering across the three channels", () => {
  it("renders the default channel with append base, skills, project context, memory and ui blocks", () => {
    const rendered = renderRequestSystemPrompt({ channel: "default" }, snapshot());

    expect(rendered.text).toContain("<tools>");
    expect(rendered.text).toContain("## read\n\nRead file contents");
    expect(rendered.text).toContain("## bash\n\nExecute bash commands (ls, grep, find, etc.)");
    expect(rendered.text).toContain("<project_context>");
    expect(rendered.text).toContain("<available_skills>");
    expect(rendered.text).toContain("<addendum>");
    expect(rendered.text.indexOf(PI_WORK_ROLE_PROMPT_BLOCK)).toBeLessThan(
      rendered.text.indexOf("APPEND_SYSTEM user content"),
    );
    expect(rendered.text.indexOf("APPEND_SYSTEM user content")).toBeLessThan(rendered.text.indexOf("<memory>"));
    expect(rendered.text.indexOf(PI_WORK_UI_TOOL_GUIDELINES[0])).toBeLessThan(rendered.text.indexOf("<memory>"));
  });

  it("puts the prefix first, keeps the full tools section and hides skills", () => {
    const rendered = renderRequestSystemPrompt(
      { channel: "prefix", prefix: "PREFIX LINE" },
      snapshot({
        toolNames: ["read", "bash", "ask_user_questions", "pi_work_ui", "subagent"],
        subagentProfiles: [{ name: "explorer", description: "Explore" }],
      }),
    );

    expect(rendered.text.startsWith("PREFIX LINE\n\n")).toBe(true);
    expect(rendered.segments[0]).toMatchObject({ id: "prefix", text: "PREFIX LINE" });
    expect(rendered.text).not.toContain("<available_skills>");
    expect(rendered.text).not.toContain("<session-tools>");
    expect(rendered.text).toContain("<memory>");
    expect(rendered.text).not.toContain(PI_WORK_UI_TOOL_GUIDELINES[0]);
    expect(rendered.text).toContain("Use ask_user_questions when you need a decision from the user");
    expect(rendered.text).toContain("Delegate independent, well-scoped tasks to a subagent");
    expect(rendered.text).toContain("`subagent_name` selects one of the configured subagents:");
    expect(rendered.text).toContain("`explorer`: Explore");
    expect(rendered.segments.map((segment) => segment.id)).not.toContain("session-tools");
    expect(rendered.segments.map((segment) => segment.id)).not.toContain("visual-replies");
  });

  it("replaces initial segments with override text and appends the required pi-work blocks", () => {
    const rendered = renderRequestSystemPrompt({ channel: "override", overrideText: "USER OVERRIDE BODY" }, snapshot());

    expect(rendered.segments.map((segment) => segment.id)).toEqual(["role", "override", "sandbox", "memory"]);
    expect(rendered.text).toBe(
      [
        PI_WORK_ROLE_PROMPT_BLOCK,
        "USER OVERRIDE BODY",
        "Sandbox mode: read-only. You can read files but cannot write, modify or delete anything.",
        "<memory>\nfrozen digest\n</memory>",
      ].join("\n\n"),
    );
    expect(rendered.text).not.toContain(PI_WORK_UI_TOOL_GUIDELINES[0]);
    expect(rendered.text).not.toContain("<tools>");
    expect(rendered.text).not.toContain("<cwd>");
    expect(rendered.text).not.toContain("APPEND_SYSTEM user content");
  });

  it("matches skills and tool guidance visibility across the three channels while keeping on-demand guidance out", () => {
    const tools = ["read", "bash", "web_search", "ask_user_questions", "pi_work_ui", "subagent"];
    const subagentProfiles = [{ name: "explorer", description: "Explore" }];
    const webGuideline = "Search first; fetch only the few pages that genuinely matter.";
    const defaultRendered = renderRequestSystemPrompt(
      { channel: "default" },
      snapshot({ toolNames: tools, subagentProfiles }),
    );
    const prefixRendered = renderRequestSystemPrompt(
      { channel: "prefix", prefix: "PREFIX LINE" },
      snapshot({ toolNames: tools, subagentProfiles }),
    );
    const overrideRendered = renderRequestSystemPrompt(
      { channel: "override", overrideText: "USER OVERRIDE BODY" },
      snapshot({ toolNames: tools, subagentProfiles }),
    );

    const sessionToolsGuidance = "Use ask_user_questions when you need a decision from the user before continuing.";
    const subagentGuidance = "Delegate independent, well-scoped tasks to a subagent";

    expect(defaultRendered.text).not.toContain(webGuideline);
    expect(defaultRendered.text).not.toContain("pi_work_ui");
    expect(defaultRendered.text).toContain("<available_skills>");
    expect(defaultRendered.text).toContain(sessionToolsGuidance);
    expect(defaultRendered.text).toContain(subagentGuidance);
    expect(prefixRendered.text).not.toContain(webGuideline);
    expect(prefixRendered.text).not.toContain("pi_work_ui");
    expect(prefixRendered.text).not.toContain("<available_skills>");
    expect(prefixRendered.text).toContain(sessionToolsGuidance);
    expect(prefixRendered.text).toContain(subagentGuidance);
    expect(overrideRendered.text).not.toContain(webGuideline);
    expect(overrideRendered.text).not.toContain("<available_skills>");
    expect(overrideRendered.text).not.toContain(sessionToolsGuidance);
    expect(overrideRendered.text).not.toContain(subagentGuidance);
  });

  it("re-renders time-of-request inputs instead of freezing them at session start", () => {
    const first = renderRequestSystemPrompt({ channel: "default" }, snapshot());
    const second = renderRequestSystemPrompt(
      { channel: "prefix", prefix: "NEW PREFIX" },
      snapshot({
        toolNames: ["read"],
        sandboxPolicy: sandboxPolicyIn("full-access"),
        memoryBlock: null,
        language: "zh",
        appendBase: [],
        hidePromptWhenNoTools: false,
      }),
    );

    expect(first.text).toContain("## bash");
    expect(first.text).toContain("<memory>");
    expect(first.text).toContain("<cwd>\n/work/project\n</cwd>");
    expect(second.text.startsWith("NEW PREFIX\n\n")).toBe(true);
    expect(second.text).not.toContain("## bash");
    expect(second.text).not.toContain("<memory>");
    expect(second.text).toContain("沙箱模式：完全访问");
    expect(second.text).toContain("<cwd>\n/work/project\n</cwd>");
  });

  it("yields an empty prompt when an explicit no-tool session has no declared tools", () => {
    expect(renderRequestSystemPrompt({ channel: "default" }, snapshot({ toolNames: [] }))).toEqual({
      segments: [],
      text: "",
    });
    expect(
      renderRequestSystemPrompt({ channel: "default" }, snapshot({ toolNames: [], hidePromptWhenNoTools: false })).text,
    ).toContain("<tools>\n(none)\n\nAdditional tools may be available.\n</tools>");
  });
});

describe("request projection uses the owned renderer for every channel", () => {
  for (const channel of ["default", "prefix", "override"] as const) {
    it(`projects the rendered ${channel} prompt while preserving the leading tool declarations`, () => {
      const rendered = renderRequestSystemPrompt(
        {
          channel,
          prefix: channel === "prefix" ? "PREFIX LINE" : null,
          overrideText: channel === "override" ? "USER OVERRIDE BODY" : null,
        },
        snapshot(),
      );
      const messages = [piBuilderHead([READ_TOOL]), userMessage("hello")];

      const projected = projectSystemPromptMessages(messages, rendered.text);

      expect(projected[0]).toMatchObject({ role: "system", content: rendered.text, timestamp: 100 });
      expect(projected[0]).not.toHaveProperty("sections");
      expect(getCurrentSystemPrompt(projected)).toBe(rendered.text);
      expect(getCurrentTools(projected).map((tool) => tool.name)).toEqual(["read"]);
      expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
      expect(projected[0]?.content).not.toContain("pi builder preamble");
      expect(getCurrentSystemPrompt(projected)).not.toContain("old pi tools");
    });
  }

  it("keeps later tool patches reflected when re-projecting a changed tool set", () => {
    const messages = [
      piBuilderHead([READ_TOOL]),
      userMessage("hello"),
      { role: "system", content: "", toolsRemoved: [{ name: "read" }], toolsAdded: [BASH_TOOL], timestamp: 150 },
    ];
    const before = renderRequestSystemPrompt({ channel: "default" }, snapshot({ toolNames: ["read"] }));
    const after = renderRequestSystemPrompt({ channel: "default" }, snapshot({ toolNames: ["bash"] }));

    const first = projectSystemPromptMessages(messages, before.text);
    const second = projectSystemPromptMessages(first, after.text);

    expect(first[0]).toMatchObject({ content: before.text });
    expect(getCurrentTools(first).map((tool) => tool.name)).toEqual(["bash"]);
    expect(second[0]).toMatchObject({ content: after.text });
    expect(getCurrentTools(second).map((tool) => tool.name)).toEqual(["bash"]);
    expect(second).toEqual(projectSystemPromptMessages(second, after.text));
  });
});
