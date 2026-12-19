// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProcessDetailsGroup } from "@/components/chat/chat-window/ProcessDetailsGroup";
import { SystemPromptBatchBlock } from "@/components/chat/SystemPromptBatchBlock";
import { I18nProvider } from "@/hooks/useI18n";
import { ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";
import {
  systemPromptBatchLabel,
  systemPromptBatchTitle,
  systemPromptBatchesFromChange,
  type SystemPromptBatch,
} from "@/lib/shared/system-prompt-batches";
import { buildSystemPromptChangeEntryData, type SystemPromptChangeEntryData } from "@/lib/shared/system-prompt-change";
import type { SystemPromptSegmentChange } from "@/lib/shared/system-prompt-segments";
import type { SystemPromptChange } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const zh = (key: string): string => (ZH_TRANSLATIONS as Record<string, string>)[key] ?? key;
const en = (key: string): string => key;

function segment(id: string, overrides: Partial<SystemPromptSegmentChange> = {}): SystemPromptSegmentChange {
  return { id, labelKey: id, mono: false, status: "added", ...overrides };
}

function batch(id: string, overrides: Partial<SystemPromptBatch> = {}): SystemPromptBatch {
  return {
    id: `e1:${id}`,
    entryId: "e1",
    channel: "default",
    initial: true,
    segment: segment(id),
    ...overrides,
  };
}

function change(data: SystemPromptChangeEntryData): SystemPromptChange {
  return { entryId: "e1", data, beforeMessageEntryId: "m2" };
}

describe("system prompt batch labels", () => {
  it("maps every segment id to the agreed Chinese label", () => {
    const cases: [string, string][] = [
      ["base", "初始化"],
      ["role", "角色"],
      ["available-tools", "加载工具"],
      ["guidelines", "加载规则"],
      ["pi-docs", "加载 Pi 文档"],
      ["append-system", "APPEND_SYSTEM.md"],
      ["sandbox", "沙箱"],
      ["visual-replies", "界面卡片"],
      ["session-tools", "会话工具"],
      ["memory", "记忆"],
      ["skills", "加载技能"],
      ["cwd", "工作目录"],
      ["prefix", "前缀"],
      ["override", "覆盖内容"],
    ];
    for (const [id, label] of cases) {
      expect(systemPromptBatchLabel(segment(id), zh)).toBe(label);
    }
  });

  it("shows agents files by basename and keeps injection labels verbatim", () => {
    expect(systemPromptBatchLabel(segment("agents:/repo/packages/app/AGENTS.md"), zh)).toBe("加载 AGENTS.md");
    expect(
      systemPromptBatchLabel(segment("reminder", { label: "tool:reminder", labelKey: undefined, injection: true }), zh),
    ).toBe("tool:reminder");
    expect(systemPromptBatchLabel(segment("role"), en)).toBe("Role");
  });

  it("uses inject, update and remove titles for each batch status", () => {
    expect(systemPromptBatchTitle(batch("sandbox"), zh)).toBe("注入系统提示词 沙箱");
    expect(systemPromptBatchTitle(batch("sandbox", { segment: segment("sandbox", { status: "updated" }) }), zh)).toBe(
      "更新系统提示词 沙箱",
    );
    expect(systemPromptBatchTitle(batch("sandbox", { segment: segment("sandbox", { status: "removed" }) }), zh)).toBe(
      "移除系统提示词 沙箱",
    );
    expect(systemPromptBatchTitle(batch("role"), en)).toBe("Inject system prompt Role");
  });
});

describe("system prompt batch replay data", () => {
  it("flattens a persisted entry into one batch per segment with its own text", () => {
    const data = buildSystemPromptChangeEntryData(
      "default",
      false,
      [segment("sandbox", { status: "updated" }), segment("memory", { status: "removed" })],
      "FULL PROMPT",
      { sandbox: "NEW SANDBOX", memory: "OLD MEMORY" },
    );

    const batches = systemPromptBatchesFromChange(change(data));

    expect(batches.map((item) => [item.id, item.text, item.segment.status])).toEqual([
      ["e1:sandbox", "NEW SANDBOX", "updated"],
      ["e1:memory", "OLD MEMORY", "removed"],
    ]);
    expect(batches.every((item) => item.beforeMessageEntryId === "m2")).toBe(true);
  });

  it("falls back to the stored prompt for legacy added or updated segments", () => {
    const legacy = buildSystemPromptChangeEntryData(
      "default",
      true,
      [segment("role"), segment("memory", { status: "removed" })],
      "LEGACY FULL PROMPT",
    );

    const batches = systemPromptBatchesFromChange(change(legacy));

    expect(batches[0]?.text).toBe("LEGACY FULL PROMPT");
    expect(batches[1]?.text).toBeUndefined();
  });
});

describe("the system prompt batch block", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.localStorage.clear();
  });

  it("folds prompt batches under the collapsed process summary until expanded", async () => {
    window.localStorage.setItem("pi-locale", "zh");
    const item = batch("role", { segment: segment("role"), text: "ROLE BODY" });
    await act(async () => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ProcessDetailsGroup, {
            turnDuration: { startMs: 1000, endMs: 2500 },
            items: [
              {
                key: item.id,
                node: createElement(SystemPromptBatchBlock, { batch: item, spacing: 8 }),
              },
            ],
          }),
        ),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    const summary = container.querySelector<HTMLElement>(".process-summary");
    expect(summary).not.toBeNull();
    expect(summary?.getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).not.toContain("注入系统提示词 角色");

    await act(async () => {
      summary?.click();
    });

    expect(container.querySelector<HTMLElement>(".process-summary")?.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("注入系统提示词 角色");
  });

  it("shows the translated batch title and reveals the batch text on click", async () => {
    window.localStorage.setItem("pi-locale", "zh");
    const item = batch("available-tools", { segment: segment("available-tools"), text: "TOOLS BODY" });
    await act(async () => {
      root.render(createElement(I18nProvider, null, createElement(SystemPromptBatchBlock, { batch: item })));
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("注入系统提示词 加载工具");
    expect(container.textContent).not.toContain("TOOLS BODY");

    const row = container.querySelector<HTMLElement>(".tool-row");
    expect(row).not.toBeNull();
    await act(async () => {
      row?.click();
    });

    expect(container.textContent).toContain("TOOLS BODY");
  });
});
