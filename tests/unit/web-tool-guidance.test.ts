import { describe, expect, it } from "vitest";
import { renderAppendSystemPrompt, renderOverrideSystemPrompt } from "@/lib/server/system-prompt/segments";
import { webToolGuidanceBlocks, PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import {
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
  ASK_USER_QUESTIONS_TOOL_NAME,
} from "@/lib/shared/ask-user-questions-tool-types";
import {
  WEB_FETCH_SYSTEM_PROMPT_BLOCK,
  WEB_FETCH_TOOL_NAME,
  WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
  WEB_SEARCH_TOOL_NAME,
} from "@/lib/shared/web-tools";
import { hasTools, promptContext, READ_ONLY_SANDBOX } from "./system-prompt-context";

describe("web tool prompt guidance", () => {
  it("only includes the guidance block for a tool the session actually has", () => {
    expect(webToolGuidanceBlocks(hasTools([WEB_SEARCH_TOOL_NAME]))).toEqual([WEB_SEARCH_SYSTEM_PROMPT_BLOCK]);
    expect(webToolGuidanceBlocks(hasTools([WEB_FETCH_TOOL_NAME]))).toEqual([WEB_FETCH_SYSTEM_PROMPT_BLOCK]);
    expect(webToolGuidanceBlocks(hasTools([]))).toEqual([]);
  });

  it("appends guidance blocks to the default append prompt", () => {
    const context = promptContext({
      sessionHasTool: hasTools([ASK_USER_QUESTIONS_TOOL_NAME, WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME]),
      webGuidance: true,
    });

    expect(renderAppendSystemPrompt(context, ["base"])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      READ_ONLY_SANDBOX,
      ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
      `${WEB_SEARCH_SYSTEM_PROMPT_BLOCK}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}`,
    ]);
  });

  it("appends only the web guidance in prefix mode, leaving the existing blocks untouched", () => {
    const context = promptContext({
      channel: "prefix",
      sessionHasTool: hasTools([ASK_USER_QUESTIONS_TOOL_NAME, WEB_SEARCH_TOOL_NAME]),
      webGuidance: true,
    });

    expect(renderAppendSystemPrompt(context, [])).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      READ_ONLY_SANDBOX,
      WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("does not change the append prompt in override mode", () => {
    const context = promptContext({
      channel: "override",
      sessionHasTool: hasTools([WEB_SEARCH_TOOL_NAME]),
      webGuidance: true,
    });

    expect(renderAppendSystemPrompt(context, ["base"])).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "base", READ_ONLY_SANDBOX]);
  });

  it("appends the web guidance to the full override prompt", () => {
    expect(
      renderOverrideSystemPrompt(
        promptContext({
          channel: "override",
          overrideText: "profile prompt",
          sessionHasTool: hasTools([WEB_FETCH_TOOL_NAME]),
          webGuidance: true,
        }),
      ),
    ).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nprofile prompt\n\n${READ_ONLY_SANDBOX}\n\n${WEB_FETCH_SYSTEM_PROMPT_BLOCK}`,
    );
    expect(renderOverrideSystemPrompt(promptContext({ channel: "override", overrideText: "profile prompt" }))).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nprofile prompt\n\n${READ_ONLY_SANDBOX}`,
    );
  });
});
