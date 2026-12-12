import { describe, expect, it, vi } from "vitest";
import {
  sessionTabMenuItems,
  type SessionTabMenuActions,
  type SessionTabMenuInput,
  type SessionTabMenuTab,
} from "@/lib/shared/session-tab-menu";

const t = (key: string) => key;

function baseInput(overrides: { actions?: Partial<SessionTabMenuActions>; tab?: Partial<SessionTabMenuTab> } = {}) {
  const input: SessionTabMenuInput = {
    actions: {
      onExport: vi.fn(),
      exportVisible: true,
      isExporting: false,
      onAutoName: vi.fn(),
      autoNameVisible: true,
      canAutoName: true,
      isAutoNaming: false,
      onCompact: vi.fn(),
      compactVisible: true,
      isCompacting: false,
      compactDisabled: false,
      ...overrides.actions,
    },
    tab: {
      kind: "session",
      index: 1,
      count: 3,
      carriesSessionActions: true,
      onReload: vi.fn(),
      onClose: vi.fn(),
      onBatchClose: vi.fn(),
      ...overrides.tab,
    },
    t,
  };
  return input;
}

function keys(input: SessionTabMenuInput) {
  return sessionTabMenuItems(input).map((item) => item.key);
}

function item(input: SessionTabMenuInput, key: string) {
  const found = sessionTabMenuItems(input).find((candidate) => candidate.key === key);
  if (!found) throw new Error(`missing menu item ${key}`);
  return found;
}

describe("sessionTabMenuItems", () => {
  it("按固定顺序产出会话动作与标签动作", () => {
    expect(keys(baseInput())).toEqual([
      "export-session",
      "export-jsonl",
      "auto-name",
      "compact",
      "reload",
      "close",
      "close-left",
      "close-right",
      "close-others",
    ]);
  });

  it("标签通过 t 渲染，不留裸英文", () => {
    const labels = sessionTabMenuItems({ ...baseInput(), t: (key) => `zh:${key}` }).map((entry) => entry.label);
    expect(labels).toEqual([
      "zh:Export session",
      "zh:Export JSONL",
      "zh:Auto-name session",
      "zh:Compact",
      "zh:Refresh",
      "zh:Close tab",
      "zh:Close tabs to the left",
      "zh:Close tabs to the right",
      "zh:Close other tabs",
    ]);
  });

  it("可见性为假的动作整项不出现，而不是变成禁用项", () => {
    const input = baseInput({
      actions: { exportVisible: false, autoNameVisible: false, compactVisible: false },
    });
    expect(keys(input)).toEqual(["reload", "close", "close-left", "close-right", "close-others"]);
  });

  it("不是当前会话的标签只给标签动作，不给别人的会话动作", () => {
    const input = baseInput({ tab: { carriesSessionActions: false } });
    expect(keys(input)).toEqual(["reload", "close", "close-left", "close-right", "close-others"]);
  });

  it("会话动作一个都不出现时不拿分隔符打头", () => {
    const input = baseInput({
      tab: { kind: "draft", carriesSessionActions: false },
      actions: { exportVisible: false, autoNameVisible: false, compactVisible: false },
    });
    expect(sessionTabMenuItems(input).filter((entry) => entry.separatorBefore)).toEqual([]);
  });

  it("会话动作全部可见性为假时也不留空的分隔符", () => {
    const input = baseInput({ actions: { exportVisible: false, autoNameVisible: false, compactVisible: false } });
    expect(sessionTabMenuItems(input).filter((entry) => entry.separatorBefore)).toEqual([]);
  });

  it("分隔符只在会话动作与标签动作之间出现一次", () => {
    const withSeparator = sessionTabMenuItems(baseInput()).filter((entry) => entry.separatorBefore);
    expect(withSeparator.map((entry) => entry.key)).toEqual(["reload"]);
  });

  it("从不让分隔符连着出现", () => {
    const input = baseInput({ tab: { kind: "draft", carriesSessionActions: false } });
    const items = sessionTabMenuItems(input);
    expect(items.some((entry, index) => entry.separatorBefore && items[index - 1]?.separatorBefore)).toBe(false);
    expect(items[0].separatorBefore).not.toBe(true);
  });

  it("导出进行中时两个导出项都禁用", () => {
    const input = baseInput({ actions: { isExporting: true } });
    expect(item(input, "export-session").disabled).toBe(true);
    expect(item(input, "export-jsonl").disabled).toBe(true);
    expect(item(baseInput(), "export-session").disabled).not.toBe(true);
  });

  it("导出项把格式传给 onExport", () => {
    const input = baseInput();
    item(input, "export-session").onSelect();
    item(input, "export-jsonl").onSelect();
    expect(input.actions.onExport).toHaveBeenNthCalledWith(1, "html");
    expect(input.actions.onExport).toHaveBeenNthCalledWith(2, "jsonl");
  });

  it("不能自动命名或正在命名时禁用自动命名", () => {
    expect(item(baseInput({ actions: { canAutoName: false } }), "auto-name").disabled).toBe(true);
    expect(item(baseInput({ actions: { isAutoNaming: true } }), "auto-name").disabled).toBe(true);
    expect(item(baseInput(), "auto-name").disabled).not.toBe(true);
  });

  it("压缩进行中或压缩不可用时禁用压缩上下文", () => {
    expect(item(baseInput({ actions: { isCompacting: true } }), "compact").disabled).toBe(true);
    expect(item(baseInput({ actions: { compactDisabled: true } }), "compact").disabled).toBe(true);
    expect(item(baseInput(), "compact").disabled).not.toBe(true);
  });

  it("刷新只在会话标签且提供回调时可用", () => {
    expect(item(baseInput(), "reload").disabled).not.toBe(true);
    expect(item(baseInput({ tab: { kind: "draft" } }), "reload").disabled).toBe(true);
    expect(item(baseInput({ tab: { onReload: undefined } }), "reload").disabled).toBe(true);
  });

  it("批量关闭按标签位置禁用", () => {
    const only = baseInput({ tab: { index: 0, count: 1 } });
    expect(item(only, "close-left").disabled).toBe(true);
    expect(item(only, "close-right").disabled).toBe(true);
    expect(item(only, "close-others").disabled).toBe(true);
    expect(item(only, "close").disabled).not.toBe(true);

    const first = baseInput({ tab: { index: 0, count: 3 } });
    expect(item(first, "close-left").disabled).toBe(true);
    expect(item(first, "close-right").disabled).not.toBe(true);
    expect(item(first, "close-others").disabled).not.toBe(true);

    const last = baseInput({ tab: { index: 2, count: 3 } });
    expect(item(last, "close-left").disabled).not.toBe(true);
    expect(item(last, "close-right").disabled).toBe(true);
  });

  it("标签动作把回调接到对应标签上", () => {
    const input = baseInput({ tab: { index: 1, count: 3 } });
    item(input, "reload").onSelect();
    item(input, "close").onSelect();
    item(input, "close-left").onSelect();
    item(input, "close-right").onSelect();
    item(input, "close-others").onSelect();
    expect(input.tab.onReload).toHaveBeenCalledTimes(1);
    expect(input.tab.onClose).toHaveBeenCalledTimes(1);
    expect(input.tab.onBatchClose).toHaveBeenNthCalledWith(1, "left");
    expect(input.tab.onBatchClose).toHaveBeenNthCalledWith(2, "right");
    expect(input.tab.onBatchClose).toHaveBeenNthCalledWith(3, "others");
  });

  it("没有批量关闭回调时四类标签动作仍可点但不会崩", () => {
    const input = baseInput({ tab: { onBatchClose: undefined } });
    expect(() => sessionTabMenuItems(input).forEach((entry) => entry.onSelect())).not.toThrow();
  });
});
