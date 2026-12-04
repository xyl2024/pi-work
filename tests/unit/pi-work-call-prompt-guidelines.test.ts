import { describe, expect, it } from "vitest";
import { piWorkCallTool } from "@/lib/server/self-tools/pi-work-call";
import { PLATFORM_CAPABILITIES } from "@/lib/server/self-tools/platform-capabilities";

const guidelinesOf = (name: keyof typeof PLATFORM_CAPABILITIES): string =>
  PLATFORM_CAPABILITIES[name].guidelines.join("\n");

const mentions = (text: string, ...needles: string[]): boolean =>
  needles.every((needle) => text.toLowerCase().includes(needle.toLowerCase()));

describe("工具级提示文本", () => {
  it("promptGuidelines 只剩一条，讲的是不确定形状就先 search", () => {
    const list = piWorkCallTool.promptGuidelines ?? [];
    expect(list).toHaveLength(1);
    expect(list[0]).not.toContain("\n");
    expect(mentions(list[0], "search", "invalid_arguments", "schema")).toBe(true);
  });

  it("promptSnippet 是一句单行说明，同时点到 search 与 call", () => {
    const snippet = piWorkCallTool.promptSnippet ?? "";
    expect(snippet).not.toContain("\n");
    expect(snippet.trim().startsWith("Pi Work platform capabilities")).toBe(true);
    expect(mentions(snippet, "search", "call")).toBe(true);
  });

  it("描述里不再有扁平动作的长篇说明，只剩开场一句与能力清单", () => {
    const lines = piWorkCallTool.description.split("\n");
    expect(lines).toHaveLength(1 + 11);
    expect(mentions(lines[0], "search", "call")).toBe(true);
  });
});

describe("使用纪律挂在各自的能力上", () => {
  it("定时任务的选项面：先问选项再问人，且不把整张清单倒进对话", () => {
    const guidelines = guidelinesOf("get_scheduled_task_options");
    expect(mentions(guidelines, "get_scheduled_task_options", "asking the user")).toBe(true);
    expect(mentions(guidelines, "every timezone")).toBe(true);
  });

  it("提案面：信息不全就反问，放权时标出默认值，摘要逐字转述", () => {
    const guidelines = guidelinesOf("propose_scheduled_task_change");
    expect(mentions(guidelines, "ask the user", "instead of")).toBe(true);
    expect(mentions(guidelines, "defaults")).toBe(true);
    expect(mentions(guidelines, "verbatim")).toBe(true);
    expect(mentions(guidelines, "compress")).toBe(true);
  });

  it("提案面：「别问了直接建」只省往返不省摘要，用户否决后不再提同一张票", () => {
    const guidelines = guidelinesOf("propose_scheduled_task_change");
    expect(mentions(guidelines, "don't ask, just create", "not the summary")).toBe(true);
    expect(mentions(guidelines, "decline", "nothing leaves")).toBe(true);
  });

  it("提案面：完整权限只能由用户说出来，通知只在选项面列了渠道时提供", () => {
    const guidelines = guidelinesOf("propose_scheduled_task_change");
    expect(mentions(guidelines, "full_access")).toBe(true);
    expect(mentions(guidelines, "notification", "get_scheduled_task_options")).toBe(true);
  });

  it("提交面：只在用户答复之后的那一回合提交", () => {
    const guidelines = guidelinesOf("commit_scheduled_task_change");
    expect(mentions(guidelines, "commit", "after the user replied")).toBe(true);
    expect(mentions(guidelines, "another user message")).toBe(true);
  });

  it("发信面：先列渠道、复述收件人，不把自己的回复转发过去", () => {
    const guidelines = guidelinesOf("send_wechat_message");
    expect(mentions(guidelines, "list_channels", "cannot be invented")).toBe(true);
    expect(mentions(guidelines, "repeat the channel", "cannot be unsent")).toBe(true);
    expect(mentions(guidelines, "own reply")).toBe(true);
  });
});
