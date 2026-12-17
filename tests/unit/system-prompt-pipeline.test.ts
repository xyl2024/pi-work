import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  runSystemPromptPipeline,
  SYSTEM_PROMPT_PIPELINE_STEPS,
  type SystemPromptPipelineInput,
} from "@/lib/server/system-prompt/pipeline";
import { forgetSystemPromptChangeBaseline } from "@/lib/server/system-prompt/change-detection";
import type { SystemPromptChangeEntryData } from "@/lib/shared/system-prompt-change";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";

const SAMPLE_PROMPT = [
  "<tools>",
  "- read: Read file contents",
  "</tools>",
  "<rules>",
  "- Be concise in your responses",
  "</rules>",
  "<docs>",
  "Pi documentation body",
  "</docs>",
  "<cwd>",
  "/work/project",
  "</cwd>",
].join("\n");

function pipelineInput(overrides: Partial<SystemPromptPipelineInput> = {}): SystemPromptPipelineInput {
  return {
    systemPrompt: SAMPLE_PROMPT,
    channel: "default",
    prefix: null,
    override: null,
    stripDefaultSections: false,
    piDocsManaged: false,
    piDocsEnabled: () => true,
    language: "en",
    ...overrides,
  };
}

describe("system prompt pipeline: declared step order", () => {
  it("declares stripping, rewrite and translation in that order, with room for more steps at the end", () => {
    expect(SYSTEM_PROMPT_PIPELINE_STEPS.map((step) => step.id)).toEqual([
      "strip-preset-docs",
      "rewrite-prefix-override",
      "translate",
      "detect-changes",
    ]);
  });
});

describe("system prompt pipeline: behavior in declared order", () => {
  it("strips preset docs before prepending the prefix", () => {
    const out = runSystemPromptPipeline(
      pipelineInput({
        channel: "prefix",
        prefix: "PREFIX LINE",
        stripDefaultSections: true,
      }),
    );

    expect(out.startsWith("PREFIX LINE\n\n")).toBe(true);
    expect(out).not.toContain("<docs>");
    expect(out).toContain("Current working directory: /work/project");
  });

  it("strips pi docs only when pi docs are managed and disabled", () => {
    const stripped = runSystemPromptPipeline(pipelineInput({ piDocsManaged: true, piDocsEnabled: () => false }));
    expect(stripped).not.toContain("<docs>");
    expect(stripped).toContain("<cwd>");

    const kept = runSystemPromptPipeline(pipelineInput({ piDocsManaged: true, piDocsEnabled: () => true }));
    expect(kept).toBe(SAMPLE_PROMPT);
  });

  it("rewrites to the override prompt before translating the rewritten text", () => {
    const overrideBody = `UNIQUE_OVERRIDE_BODY\n\nBe concise in your responses`;
    const out = runSystemPromptPipeline(
      pipelineInput({
        channel: "override",
        override: () => `${PI_WORK_ROLE_PROMPT_BLOCK}\n\n${overrideBody}`,
        language: "zh",
      }),
    );

    expect(out).not.toContain("<tools>");
    expect(out).not.toContain("Be concise in your responses");
    expect(out).toContain("回复保持简洁");
    const roleIndex = out.indexOf("角色：");
    const overrideIndex = out.indexOf("UNIQUE_OVERRIDE_BODY");
    expect(roleIndex).toBeGreaterThanOrEqual(0);
    expect(overrideIndex).toBeGreaterThan(roleIndex);
  });

  it("ignores the incoming prompt when an override exists", () => {
    const out = runSystemPromptPipeline(
      pipelineInput({
        channel: "override",
        override: () => "OVERRIDE ONLY",
      }),
    );
    expect(out).toBe("OVERRIDE ONLY");
  });

  it("translates the final prompt for chinese and leaves english untouched", () => {
    expect(runSystemPromptPipeline(pipelineInput({ language: "en" }))).toBe(SAMPLE_PROMPT);

    const translated = runSystemPromptPipeline(pipelineInput({ language: "zh" }));
    expect(translated).toContain("回复保持简洁");
    expect(translated).not.toContain("Be concise in your responses");
  });
});

describe("system prompt pipeline: change detection at the end", () => {
  const PROMPT_WITH_ROLE = [SAMPLE_PROMPT, `<addendum>\n${PI_WORK_ROLE_PROMPT_BLOCK}\n</addendum>`].join("\n\n");
  const STRUCTURED = [{ id: "role" as const, name: "角色", text: PI_WORK_ROLE_PROMPT_BLOCK }];

  function detector(sessionId: string, entries: SystemPromptChangeEntryData[]) {
    return {
      sessionId,
      structuredSegments: STRUCTURED,
      hasExistingEntry: () => false,
      appendEntry: (data: SystemPromptChangeEntryData) => entries.push(data),
    };
  }

  it("emits one initial entry on first injection and stays silent while the prompt is unchanged", () => {
    const sessionId = randomUUID();
    const entries: SystemPromptChangeEntryData[] = [];

    runSystemPromptPipeline(
      pipelineInput({ systemPrompt: PROMPT_WITH_ROLE, changeDetection: detector(sessionId, entries) }),
    );
    runSystemPromptPipeline(
      pipelineInput({ systemPrompt: PROMPT_WITH_ROLE, changeDetection: detector(sessionId, entries) }),
    );
    forgetSystemPromptChangeBaseline(sessionId);

    expect(entries).toHaveLength(1);
    expect(entries[0].initial).toBe(true);
    expect(entries[0].channel).toBe("default");
    expect(entries[0].segments.map((segment) => segment.id)).toContain("role");
    expect(entries[0].segments.map((segment) => segment.id)).toContain("available-tools");
  });

  it("emits only the changed segment after the prompt changes", () => {
    const sessionId = randomUUID();
    const entries: SystemPromptChangeEntryData[] = [];

    runSystemPromptPipeline(
      pipelineInput({ systemPrompt: PROMPT_WITH_ROLE, changeDetection: detector(sessionId, entries) }),
    );
    runSystemPromptPipeline(
      pipelineInput({
        systemPrompt: PROMPT_WITH_ROLE.replace("/work/project", "/elsewhere"),
        changeDetection: detector(sessionId, entries),
      }),
    );
    forgetSystemPromptChangeBaseline(sessionId);

    expect(entries).toHaveLength(2);
    expect(entries[1].initial).toBe(false);
    expect(entries[1].segments).toEqual([
      { id: "cwd", labelKey: "Current working directory", mono: false, status: "updated" },
    ]);
  });

  it("detects a language switch as a change to the translated prompt", () => {
    const sessionId = randomUUID();
    const entries: SystemPromptChangeEntryData[] = [];

    runSystemPromptPipeline(
      pipelineInput({ systemPrompt: PROMPT_WITH_ROLE, language: "en", changeDetection: detector(sessionId, entries) }),
    );
    runSystemPromptPipeline(
      pipelineInput({ systemPrompt: PROMPT_WITH_ROLE, language: "zh", changeDetection: detector(sessionId, entries) }),
    );
    forgetSystemPromptChangeBaseline(sessionId);

    expect(entries).toHaveLength(2);
    expect(entries[1].initial).toBe(false);
    expect(entries[1].segments.map((segment) => segment.id)).toContain("role");
  });
});
