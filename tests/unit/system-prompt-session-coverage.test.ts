import { getCurrentSystemPrompt, getCurrentTools, type Tool } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { projectSystemPromptMessages } from "@/lib/server/system-prompt/projection";
import { renderRequestSystemPrompt, type SystemPromptRequestSnapshot } from "@/lib/server/system-prompt/request";
import type { SystemPromptChannelOptions } from "@/lib/server/system-prompt/request";
import { subagentChildSessionStartOptions, LEGACY_SUBAGENT_SYSTEM_PROMPT } from "@/lib/server/subagent-restore";
import { resolveSubagentTaskConfig } from "@/lib/server/subagent-tasks";
import { ASSISTANT_SYSTEM_PROMPT } from "@/lib/shared/assistant-prompt";
import type { SubagentProfile } from "@/lib/shared/subagent";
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

const SKILLS = [{ name: "code-review", description: "Review changes", filePath: "/skills/code-review/SKILL.md" }];

function snapshot(overrides: Partial<SystemPromptRequestSnapshot> = {}): SystemPromptRequestSnapshot {
  return {
    cwd: "/work/project",
    toolNames: ["read", "bash"],
    skills: SKILLS,
    contextFiles: [{ path: "/repo/AGENTS.md", content: "# Rules" }],
    sandboxPolicy: sandboxPolicyIn("read-only"),
    memoryBlock: "<memory>\nfrozen digest\n</memory>",
    visualReplies: false,
    language: "en",
    piDocsEnabled: true,
    appendBase: ["APPEND_SYSTEM user content"],
    hidePromptWhenNoTools: true,
    ...overrides,
  };
}

function transcript(tools: Tool[] = [READ_TOOL, BASH_TOOL]) {
  return [
    {
      role: "system",
      content: "",
      sections: { preamble: "pi builder preamble", tools: "old pi tools", rules: "old pi rules" },
      toolsAdded: tools,
      timestamp: 100,
    },
    { role: "user", content: [{ type: "text", text: "hello" }], timestamp: 200 },
  ];
}

function profile(overrides: Partial<SubagentProfile> = {}): SubagentProfile {
  return {
    name: "helper",
    description: "helps",
    systemPrompt: "DO THE TASK",
    inheritSystemPrompt: false,
    tools: ["read", "bash"],
    thinkingLevel: "off",
    sandboxPolicy: sandboxPolicyIn("read-only"),
    timeoutMs: 60_000,
    ...overrides,
  } as SubagentProfile;
}

function channelForOptions(options: { systemPromptOverride?: string; systemPromptPrefix?: string }) {
  return {
    channel: options.systemPromptOverride
      ? ("override" as const)
      : options.systemPromptPrefix
        ? ("prefix" as const)
        : ("default" as const),
    prefix: options.systemPromptPrefix ?? null,
    overrideText: options.systemPromptOverride ?? null,
  };
}

interface SessionPathCase {
  name: string;
  channel: SystemPromptChannelOptions;
}

function sessionPaths(): SessionPathCase[] {
  const inherited = subagentChildSessionStartOptions(
    resolveSubagentTaskConfig({
      profile: profile({ inheritSystemPrompt: true }),
      cwd: "/work/project",
      parentModel: { provider: "p", modelId: "m" },
      parentSystemPrompt: "PARENT RENDERED PROMPT",
    }),
    "parent-session",
  );
  const ownProfile = subagentChildSessionStartOptions(
    resolveSubagentTaskConfig({
      profile: profile(),
      cwd: "/work/project",
      parentModel: { provider: "p", modelId: "m" },
      parentSystemPrompt: "PARENT RENDERED PROMPT",
    }),
    "parent-session",
  );
  return [
    { name: "foreground session", channel: { channel: "default" } },
    { name: "scheduled unattended session", channel: { channel: "default" } },
    { name: "channel session", channel: { channel: "default" } },
    { name: "subagent inheriting the parent prompt", channel: channelForOptions(inherited) },
    { name: "subagent with its own prompt", channel: channelForOptions(ownProfile) },
    {
      name: "legacy subagent restore",
      channel: {
        channel: "prefix",
        prefix: LEGACY_SUBAGENT_SYSTEM_PROMPT,
        stripDefaultSections: true,
      } as SystemPromptChannelOptions,
    },
    {
      name: "assistant session",
      channel: { channel: "override", overrideText: ASSISTANT_SYSTEM_PROMPT },
    },
  ];
}

describe("session creation paths share one renderer and one request-time projection", () => {
  for (const path of sessionPaths()) {
    it(`${path.name} projects its rendered prompt as the only system message`, () => {
      const rendered = renderRequestSystemPrompt(path.channel, snapshot());
      const messages = transcript();

      const projected = projectSystemPromptMessages(messages, rendered.text);

      expect(rendered.text.length).toBeGreaterThan(0);
      expect(projected[0]).toMatchObject({ role: "system", content: rendered.text });
      expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
      expect(getCurrentSystemPrompt(projected)).toBe(rendered.text);
      expect(getCurrentSystemPrompt(projected)).not.toContain("pi builder preamble");
      expect(getCurrentSystemPrompt(projected)).not.toContain("old pi tools");
      expect(getCurrentTools(projected).map((tool) => tool.name)).toEqual(["read", "bash"]);
      expect(projectSystemPromptMessages(projected, rendered.text)).toEqual(projected);
    });
  }

  it("keeps the same pi-work segment content rules across paths", () => {
    const reference = renderRequestSystemPrompt({ channel: "default" }, snapshot());
    const roleText = reference.segments.find((segment) => segment.id === "role")?.text;
    const sandboxText = reference.segments.find((segment) => segment.id === "sandbox")?.text;

    expect(roleText).toBeTruthy();
    expect(sandboxText).toBe(
      "Sandbox mode: read-only. You can read files but cannot write, modify or delete anything.",
    );
    expect(reference.text).toContain("<memory>\nfrozen digest\n</memory>");

    for (const path of sessionPaths()) {
      const rendered = renderRequestSystemPrompt(path.channel, snapshot());

      expect(rendered.segments.find((segment) => segment.id === "role")?.text).toBe(roleText);
      expect(rendered.segments.find((segment) => segment.id === "sandbox")?.text).toBe(sandboxText);
      expect(rendered.segments.find((segment) => segment.id === "memory")?.text).toBe(
        "<memory>\nfrozen digest\n</memory>",
      );
      expect(rendered.text).toContain("frozen digest");
    }
  });

  it("applies each channel's own skill and initial-section rules without a second prompt source", () => {
    const foreground = renderRequestSystemPrompt({ channel: "default" }, snapshot());
    const [inheritPath, ownPath, legacyPath, assistantPath] = sessionPaths().slice(3);

    expect(foreground.text).toContain("<available_skills>");
    expect(foreground.text).toContain("<project_context>");

    const inherited = renderRequestSystemPrompt(inheritPath.channel, snapshot());
    expect(inherited.segments.map((segment) => segment.id)).toEqual(["role", "override", "sandbox", "memory"]);
    expect(inherited.text).toContain("PARENT RENDERED PROMPT");
    expect(inherited.text).not.toContain("<tools>");
    expect(inherited.text).not.toContain("<available_skills>");
    expect(inherited.text).not.toContain("<project_context>");

    const own = renderRequestSystemPrompt(ownPath.channel, snapshot());
    expect(own.text.startsWith(`DO THE TASK\n\nYour current working directory is /work/project\n\n`)).toBe(true);
    expect(own.text).toContain("<tools>");
    expect(own.text).not.toContain("<available_skills>");

    const legacy = renderRequestSystemPrompt(legacyPath.channel, snapshot());
    expect(legacy.text.startsWith(LEGACY_SUBAGENT_SYSTEM_PROMPT)).toBe(true);
    expect(legacy.text).not.toContain("<docs>");
    expect(legacy.text).not.toContain("<available_skills>");

    const assistant = renderRequestSystemPrompt(assistantPath.channel, snapshot());
    expect(assistant.text).toContain(ASSISTANT_SYSTEM_PROMPT);
    expect(assistant.text).not.toContain("<tools>");
    expect(assistant.text).not.toContain("<available_skills>");
  });
});
