import { describe, expect, it } from "vitest";
import { piWorkCallTool, PI_WORK_CALL_DESCRIPTION } from "@/lib/server/self-tools/pi-work-call";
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

  it("描述只有开场说明与指路 search 两句，不再逐条列出能力", () => {
    expect(piWorkCallTool.description).toBe(PI_WORK_CALL_DESCRIPTION);
    const [header, pointer] = piWorkCallTool.description.split("\n");
    expect(mentions(header, "Pi Work platform capabilities", "search", "call", "arguments")).toBe(true);
    expect(mentions(pointer, "`search` with no query", "list every platform capability")).toBe(true);
    for (const name of Object.keys(PLATFORM_CAPABILITIES)) {
      expect(piWorkCallTool.description, name).not.toContain(name);
    }
  });
});

describe("使用纪律挂在各自的能力上", () => {
  it("改任务面：一次调用就落库，不再有提案与二次确认", () => {
    const guidelines = guidelinesOf("change_scheduled_task");
    expect(mentions(guidelines, "change_scheduled_task", "one", "same step")).toBe(true);
    expect(mentions(guidelines, "never ask the user for a confirmation")).toBe(true);
    expect(mentions(guidelines, "propose")).toBe(false);
    expect(mentions(guidelines, "commit")).toBe(false);
  });

  it("改任务面：信息不全就反问，摘要逐行转述、不压成一句", () => {
    const guidelines = guidelinesOf("change_scheduled_task");
    expect(mentions(guidelines, "ask the user", "instead of")).toBe(true);
    expect(mentions(guidelines, "relay the returned summary", "one line per fact")).toBe(true);
    expect(mentions(guidelines, "never compressed")).toBe(true);
  });

  it("改任务面：摘要出现 full_access 时必须原样复述那句后果", () => {
    const guidelines = guidelinesOf("change_scheduled_task");
    expect(mentions(guidelines, "full_access", "repeat its sentence", "no human confirmation")).toBe(true);
  });

  it("改任务面：模型、目录、工具名先查目录再填，而不是猜", () => {
    const guidelines = guidelinesOf("change_scheduled_task");
    expect(mentions(guidelines, "list_models", "list_workspaces", "list_tools")).toBe(true);
    expect(mentions(guidelines, "instead of guessing")).toBe(true);
  });

  it("改任务面：通知只提供给 list_channels 报告过的渠道", () => {
    const guidelines = guidelinesOf("change_scheduled_task");
    expect(mentions(guidelines, "notification", "list_channels")).toBe(true);
  });

  it("列工具面：list_tools 会起一次 probe，只在真需要工具名时才调", () => {
    const guidelines = guidelinesOf("list_tools");
    expect(mentions(guidelines, "probe", "only when tool names are actually needed")).toBe(true);
  });

  it("发信面：先列渠道、复述收件人，不把自己的回复转发过去", () => {
    const guidelines = guidelinesOf("send_wechat_message");
    expect(mentions(guidelines, "list_channels", "cannot be invented")).toBe(true);
    expect(mentions(guidelines, "repeat the channel", "cannot be unsent")).toBe(true);
    expect(mentions(guidelines, "own reply")).toBe(true);
  });

  it("发钉钉面：先复述收件人与正文，收不回，多候选停下问人", () => {
    const guidelines = guidelinesOf("send_dingtalk_message");
    expect(mentions(guidelines, "repeat the recipient and the body", "cannot be unsent")).toBe(true);
    expect(mentions(guidelines, "let the user choose", "never pick one yourself")).toBe(true);
    expect(mentions(guidelines, "no such target")).toBe(true);
    expect(mentions(guidelines, "never build `dws` commands in bash")).toBe(true);
  });
});
