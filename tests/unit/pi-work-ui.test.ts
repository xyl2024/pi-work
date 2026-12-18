import { describe, expect, it } from "vitest";
import { piWorkUiReplyChoice, piWorkUiReplyConfirm, PI_WORK_UI_REPLY_MARKER } from "@/lib/shared/pi-work-ui";
import { PI_WORK_UI_TOOL_NAME, PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { PI_WORK_ROLE_PROMPT_BLOCK, visualRepliesPromptBlock } from "@/lib/server/web-tool-guidance";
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

describe("visual replies prompt injection", () => {
  const prompt = (visualReplies: boolean) =>
    renderRequestSystemPrompt(
      { channel: "default" },
      {
        cwd: "/work/project",
        toolNames: [PI_WORK_UI_TOOL_NAME],
        sandboxPolicy: sandboxPolicyIn("read-only"),
        memoryBlock: "memory",
        visualReplies,
        language: "en",
        piDocsEnabled: false,
        appendBase: ["base"],
      },
    )
      .segments.filter((segment) =>
        ["role", "append-system", "sandbox", "memory", "visual-replies"].includes(segment.id),
      )
      .map((segment) => ({ id: segment.id, text: segment.text }));

  it("appends the ui block last for default sessions", () => {
    expect(prompt(true)).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "append-system", text: "base" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "memory" },
      { id: "visual-replies", text: PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK },
    ]);
  });

  it("omits the ui block when disabled", () => {
    expect(prompt(false)).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "append-system", text: "base" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "memory" },
    ]);
  });

  it("omits the ui block when the tool is not in the session", () => {
    expect(visualRepliesPromptBlock(true, (name) => name !== "pi_work_ui")).toBeNull();
  });

  it("injects the ui block when the switch is on and the tool is present", () => {
    expect(visualRepliesPromptBlock(true, (name) => name === "pi_work_ui")).toBe(PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK);
  });

  it("injects the tool block and no fence protocol", () => {
    const block = visualRepliesPromptBlock(true, () => true)!;
    expect(block).not.toContain("fenced");
    expect(block).toContain("`pi_work_ui` tool");
  });
});
describe("pi_work_ui tool prompt block", () => {
  const block = PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK;

  it("spells out the call order", () => {
    const list = block.indexOf('action: "list"');
    const schema = block.indexOf("`get_schema`");
    const render = block.indexOf("`render`");
    expect(list).toBeGreaterThan(-1);
    expect(schema).toBeGreaterThan(list);
    expect(render).toBeGreaterThan(schema);
    expect(block).not.toContain("`search`");
  });

  it("asks for one card instead of several and for self-repair on failure", () => {
    expect(block).toContain("one card");
    expect(block).toMatch(/fix the program/);
    expect(block).toMatch(/Never stop to ask the user/);
  });

  it("names the root component and the confirmation shape", () => {
    expect(block).toContain("Stack");
    expect(block).toContain("one line of confirmation");
  });

  it("stays english only", () => {
    expect(/\p{Script=Han}/u.test(block)).toBe(false);
  });
});
