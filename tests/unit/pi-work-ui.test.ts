import { describe, expect, it } from "vitest";
import {
  piWorkUiReplyChoice,
  piWorkUiReplyConfirm,
  PI_WORK_UI_REPLY_MARKER,
  PI_WORK_UI_SYSTEM_PROMPT_BLOCK,
} from "@/lib/shared/pi-work-ui";
import { composeAppendSystemPrompt, PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";

describe("pi-work-ui replies", () => {
  it("builds a choice reply", () => {
    expect(piWorkUiReplyChoice({ labels: ["Plan A", "Plan B"] })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nChoice: Plan A, Plan B`,
    );
  });

  it("builds a choice reply with title and freetext", () => {
    expect(piWorkUiReplyChoice({ title: "deploy", labels: ["A"], freetext: " wait", choiceLabel: "选择", otherLabel: "其他" })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\ndeploy\n选择: A\n其他: wait`,
    );
  });

  it("builds confirm replies", () => {
    expect(piWorkUiReplyConfirm({ confirmed: true, label: "go", defaultLabel: "Confirm", confirmWord: "Confirm" })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nConfirm: go`,
    );
    expect(piWorkUiReplyConfirm({ confirmed: false, label: "Cancel", defaultLabel: "Cancel", cancelWord: "Cancel" })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nCancel`,
    );
  });
});

describe("visual replies prompt injection", () => {
  it("appends the ui block for default sessions", () => {
    const out = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: ["base"],
      sessionBlocks: ["session"],
      webBlocks: [],
      memoryBlock: null,
      uiBlock: PI_WORK_UI_SYSTEM_PROMPT_BLOCK,
    });
    expect(out).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "base", "session", PI_WORK_UI_SYSTEM_PROMPT_BLOCK]);
  });

  it("omits the ui block when disabled", () => {
    const out = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: ["base"],
      sessionBlocks: [],
      webBlocks: [],
      memoryBlock: "memory",
      uiBlock: null,
    });
    expect(out).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "base", "memory"]);
  });
});
