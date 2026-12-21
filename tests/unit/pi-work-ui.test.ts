import { describe, expect, it } from "vitest";
import { piWorkUiReplyChoice, piWorkUiReplyConfirm, PI_WORK_UI_REPLY_MARKER } from "@/lib/shared/pi-work-ui";
import { PI_WORK_UI_TOOL_GUIDELINES, PI_WORK_UI_TOOL_NAME } from "@/lib/shared/pi-work-ui-tool-types";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { renderToolPromptEntry } from "@/lib/server/system-prompt/transcript";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { READ_ONLY_SANDBOX, sandboxPolicyIn } from "./system-prompt-context";

describe("pi-work-ui replies", () => {
  it("builds a choice reply", () => {
    expect(piWorkUiReplyChoice({ labels: ["Plan A", "Plan B"] })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nChoice: Plan A, Plan B`,
    );
  });

  it("builds a choice reply with title and freetext", () => {
    expect(
      piWorkUiReplyChoice({
        title: "deploy",
        labels: ["A"],
        freetext: " wait",
        choiceLabel: "选择",
        otherLabel: "其他",
      }),
    ).toBe(`${PI_WORK_UI_REPLY_MARKER}\ndeploy\n选择: A\n其他: wait`);
  });

  it("builds confirm replies", () => {
    expect(
      piWorkUiReplyConfirm({ confirmed: true, label: "go", defaultLabel: "Confirm", confirmWord: "Confirm" }),
    ).toBe(`${PI_WORK_UI_REPLY_MARKER}\nConfirm: go`);
    expect(
      piWorkUiReplyConfirm({ confirmed: false, label: "Cancel", defaultLabel: "Cancel", cancelWord: "Cancel" }),
    ).toBe(`${PI_WORK_UI_REPLY_MARKER}\nCancel`);
  });
});

function renderUiPrompt(visualReplies: boolean, overrides: { hiddenToolNames?: string[] } = {}) {
  return renderRequestSystemPrompt(
    { channel: "default" },
    {
      cwd: "/work/project",
      toolNames: [PI_WORK_UI_TOOL_NAME],
      hiddenToolNames: overrides.hiddenToolNames,
      sandboxPolicy: sandboxPolicyIn("read-only"),
      memoryBlock: "memory",
      visualReplies,
      language: "en",
      piDocsEnabled: false,
      appendBase: ["base"],
    },
  );
}

const toolsEntry = (visualReplies: boolean) =>
  renderUiPrompt(visualReplies).segments.find((segment) => segment.id === "available-tools")!.text;

describe("visual replies prompt injection", () => {
  it("keeps the addendum free of a ui block for default sessions", () => {
    const addendum = renderUiPrompt(true)
      .segments.filter((segment) =>
        ["role", "append-system", "sandbox", "memory", "visual-replies"].includes(segment.id),
      )
      .map((segment) => ({ id: segment.id, text: segment.text }));
    expect(addendum).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "append-system", text: "base" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "memory" },
    ]);
  });

  it("keeps on-demand ui guidance out of the system prompt when the switch is on", () => {
    expect(toolsEntry(true)).toBe("(none)\n\nAdditional tools may be available.");
    expect(toolsEntry(false)).toBe("(none)\n\nAdditional tools may be available.");
  });

  it("omits a hidden always-on tool entry", () => {
    const rendered = renderRequestSystemPrompt(
      { channel: "default" },
      {
        cwd: "/work/project",
        toolNames: ["read"],
        hiddenToolNames: ["read"],
        sandboxPolicy: sandboxPolicyIn("read-only"),
        memoryBlock: "memory",
        visualReplies: true,
        language: "en",
        piDocsEnabled: false,
        appendBase: ["base"],
      },
    );
    expect(rendered.segments.find((segment) => segment.id === "available-tools")?.text).toBe(
      "(none)\n\nAdditional tools may be available.",
    );
  });
});

const entryOf = (visualReplies: boolean) => renderToolPromptEntry(PI_WORK_UI_TOOL_NAME, { visualReplies }) ?? "";

describe("pi_work_ui tool entry", () => {
  it("attaches the 4 card guidelines when the switch is on", () => {
    const entry = entryOf(true);
    for (const guideline of PI_WORK_UI_TOOL_GUIDELINES) {
      expect(entry).toContain(`- ${guideline}`);
    }
  });

  it("keeps the snippet and contribution guidelines but drops the card guidelines when off", () => {
    const entry = entryOf(false);
    expect(entry).toContain("## pi_work_ui\n\nDraw a card or a chart in the conversation");
    expect(entry).toContain("Call pi_work_ui list once at the start of the session before the first card");
    expect(entry).toContain("If render returns validation errors, fix the program and call render again");
    for (const guideline of PI_WORK_UI_TOOL_GUIDELINES) {
      expect(entry).not.toContain(guideline);
    }
  });

  it("spells out the call order once through the contribution guidelines", () => {
    const entry = entryOf(true);
    const list = entry.indexOf("Call pi_work_ui list once at the start of the session before the first card");
    const schema = entry.indexOf("get_schema");
    const render = entry.indexOf("`render`");
    expect(list).toBeGreaterThan(-1);
    expect(schema).toBeGreaterThan(list);
    expect(render).toBeGreaterThan(schema);
    expect(entry).not.toContain("`search`");
    expect(entry).not.toContain('action: "list"');
  });

  it("asks for one card instead of several and carries self-repair", () => {
    const entry = entryOf(true);
    expect(entry).toContain("one card");
    expect(entry).toContain("fix the program and call render again");
    expect(entry).not.toContain("Never stop to ask the user");
  });

  it("names the root component and the confirmation shape", () => {
    const entry = entryOf(true);
    expect(entry).toContain("Stack");
    expect(entry).toContain("one line of confirmation");
  });

  it("does not advertise the retired fenced protocol", () => {
    const entry = entryOf(true);
    expect(entry).not.toMatch(/fenced/i);
    expect(entry).not.toContain("```");
    expect(entry).toContain("`pi_work_ui` tool");
    expect(PI_WORK_UI_TOOL_GUIDELINES.join("\n")).not.toMatch(/fenced/i);
  });

  it("keeps only the 4 incremental card guidelines", () => {
    expect(PI_WORK_UI_TOOL_GUIDELINES).toHaveLength(4);
    expect(PI_WORK_UI_TOOL_GUIDELINES.some((guideline) => /\p{Script=Han}/u.test(guideline))).toBe(false);
    expect(PI_WORK_UI_TOOL_GUIDELINES.join("\n")).not.toContain("Before the first card");
    expect(PI_WORK_UI_TOOL_GUIDELINES.join("\n")).not.toContain("returns an error");
  });
});
