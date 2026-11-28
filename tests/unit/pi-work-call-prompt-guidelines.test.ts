import { describe, expect, it } from "vitest";
import { piWorkCallTool } from "@/lib/server/self-tools/pi-work-call";

const guidelines = (piWorkCallTool.promptGuidelines ?? []).join("\n").toLowerCase();
const description = piWorkCallTool.description.toLowerCase();
const snippet = (piWorkCallTool.promptSnippet ?? "").toLowerCase();

function mentions(text: string, ...needles: string[]): boolean {
  return needles.every((needle) => text.includes(needle));
}

describe("工具描述是给模型看的规格", () => {
  it("每条 guideline 都是单行，且不重复", () => {
    const list = piWorkCallTool.promptGuidelines ?? [];
    expect(list.length).toBeGreaterThan(0);
    for (const guideline of list) expect(guideline).not.toContain("\n");
    expect(new Set(list).size).toBe(list.length);
  });

  it("先查选项再问，问的时候把可选项抄进对话", () => {
    expect(mentions(guidelines, "get_scheduled_task_options", "ask")).toBe(true);
    expect(mentions(guidelines, "every timezone")).toBe(true);
  });

  it("提案摘要必须逐字转述，不许压缩成一行", () => {
    expect(mentions(guidelines, "verbatim")).toBe(true);
    expect(mentions(guidelines, "compress")).toBe(true);
  });

  it("收到用户答复之后才提交，「别问了直接建」只省往返不省摘要", () => {
    expect(mentions(guidelines, "commit", "after the user replied")).toBe(true);
    expect(mentions(guidelines, "don't ask, just create", "not the summary")).toBe(true);
  });

  it("信息不全时反问，明确放权时用默认值并标出默认值", () => {
    expect(mentions(guidelines, "ask the user", "instead of")).toBe(true);
    expect(mentions(guidelines, "defaults")).toBe(true);
  });

  it("用户否决后不再提同一张票", () => {
    expect(mentions(guidelines, "decline", "nothing leaves")).toBe(true);
  });

  it("完整权限只能由用户说出来，且必须原句念出", () => {
    expect(mentions(guidelines, "full_access")).toBe(true);
  });

  it("描述里写清提案与提交是两步，且提案不是写操作", () => {
    expect(mentions(description, "without writing anything")).toBe(true);
    expect(mentions(description, "only after the user replies", "second user message")).toBe(true);
  });

  it("选了通知就必须能用上：选项面列出渠道，提案面能传 notification", () => {
    expect(mentions(guidelines, "notification", "get_scheduled_task_options")).toBe(true);
    expect(mentions(description, "notification channels")).toBe(true);
  });

  it("snippet 保持一行，并点明提案摘要是给人看的", () => {
    expect(snippet).not.toContain("\n");
    expect(mentions(snippet, "summary")).toBe(true);
  });
});
