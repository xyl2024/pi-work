// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ChannelExecutionConfig } from "@/components/panels/channels/ChannelExecutionConfig";
import type { ChannelRecord } from "@/lib/shared/channels/types";
import type { ChannelExecutionPatch } from "@/lib/client/channels-io";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import type { ToolInfo } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const META: SchedulerModelMeta = {
  modelList: [
    { id: "claude-sonnet", name: "Sonnet", provider: "anthropic" },
    { id: "gpt-5", name: "GPT-5", provider: "openai" },
  ],
  thinkingLevels: { "anthropic:claude-sonnet": ["low", "high"] },
  thinkingLevelMaps: {},
  defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
  modelIcons: {},
};

const TOOLS: ToolInfo[] = [
  { name: "bash", description: "" },
  { name: "read", description: "" },
  { name: "edit", description: "" },
];

function channel(overrides: Partial<ChannelRecord> = {}): ChannelRecord {
  return {
    id: "channel-1",
    name: "频道",
    provider: "wechat",
    status: "connected",
    workspaceId: "/work/team",
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: "all",
    sandboxPolicy: { mode: "workspace-write", approval: "never" },
    currentSessionId: null,
    syncBuf: "",
    accountId: null,
    userId: null,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;
let onChange: (patch: ChannelExecutionPatch) => void;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  onChange = vi.fn();
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({}), { status: 200 }));
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

async function render(record: ChannelRecord = channel(), meta: SchedulerModelMeta = META): Promise<string> {
  const element: ReactElement = createElement(ChannelExecutionConfig, {
    channel: record,
    modelMeta: meta,
    availableTools: TOOLS,
    toolsLoading: false,
    toolsError: null,
    workspaceCwds: ["/work/team", "/work/other"],
    workspaceBroken: false,
    onRetryTools: () => {},
    onChange,
  });
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
  return container.textContent ?? "";
}

function field(label: string): HTMLElement {
  const labelEl = [...container.querySelectorAll("div")].find((el) => el.textContent?.trim() === label);
  if (!labelEl?.parentElement) throw new Error(`no field labelled ${label}`);
  return labelEl.parentElement;
}

function button(root: ParentNode, text: string): HTMLButtonElement {
  const found = [...root.querySelectorAll("button")].find((el) => el.textContent?.includes(text));
  if (!found) throw new Error(`no button with ${text}`);
  return found;
}

function click(target: Element | null): void {
  act(() => {
    (target as HTMLElement).click();
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("ChannelExecutionConfig", () => {
  it("labels the five rows and names the model the default resolves to", async () => {
    const text = await render();

    for (const label of ["Working directory", "Model", "Thinking level", "Sandbox mode", "Tool set"]) {
      expect(text, label).toContain(label);
    }
    expect(text).toContain("/work/team");
    expect(text).toContain("All tools");
    expect(text).toContain("Auto-deny risky actions");
    expect(field("Model").textContent).toContain("Default (now: Sonnet)");
    expect(field("Thinking level").textContent).toContain("Default (now: Sonnet)");
  });

  it("shows the configured model, thinking level, tools and sandbox tier", async () => {
    const text = await render(
      channel({
        modelProvider: "openai",
        modelId: "gpt-5",
        thinkingLevel: "high",
        toolNames: ["read", "bash"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
      }),
    );

    expect(field("Model").textContent).toContain("GPT-5");
    expect(field("Thinking level").textContent).toContain("high");
    expect(field("Tool set").textContent).toContain("Custom selection (2/3)");
    expect(field("Sandbox mode").textContent).toContain("Full access");
    expect(text).not.toContain("Default (now:");
  });

  it("falls back to a bare default label when no default model is known", async () => {
    await render(channel(), { ...META, defaultModel: null });

    expect(field("Model").textContent).toContain("Default");
    expect(field("Model").textContent).not.toContain("Default (now:");
  });

  it("offers only the two sandbox tiers and saves the whole policy of the picked one", async () => {
    await render();

    click(button(field("Sandbox mode"), "Auto-deny risky actions"));

    expect(field("Sandbox mode").textContent).not.toContain("Read-only");
    expect(field("Sandbox mode").textContent).not.toContain("Ask before approving");
    click(button(field("Sandbox mode"), "Full access"));

    expect(onChange).toHaveBeenCalledWith({ sandboxPolicy: { mode: "full-access", approval: "never" } });
  });

  it("saves a thinking level the moment it is picked", async () => {
    await render();

    click(button(field("Thinking level"), "Default (now: Sonnet)"));
    click(button(field("Thinking level"), "high"));

    expect(onChange).toHaveBeenCalledWith({ thinkingLevel: "high" });
  });

  it("saves the picked model as the two model columns", async () => {
    await render();

    click(button(field("Model"), "Default (now: Sonnet)"));
    await settle();
    click(button(document.body, "GPT-5"));

    expect(onChange).toHaveBeenCalledWith({ modelProvider: "openai", modelId: "gpt-5" });
  });

  it("narrows the tool set one tool at a time and can go back to all tools", async () => {
    await render();

    click(button(field("Tool set"), "All tools"));
    await settle();
    const checkbox = [...document.body.querySelectorAll("input[type='checkbox']")].find((el) =>
      (el as HTMLInputElement).closest("label")?.textContent?.includes("bash"),
    );
    click(checkbox ?? null);

    expect(onChange).toHaveBeenCalledWith({ toolNames: ["read", "edit"] });
  });

  it("says which model actually runs when the configured one is gone", async () => {
    await render(channel({ modelProvider: "anthropic", modelId: "claude-gone" }));

    expect(field("Model").textContent).toContain("Config is invalid, using Sonnet");
    expect(field("Thinking level").textContent).not.toContain("Config is invalid");
    expect(field("Sandbox mode").textContent).not.toContain("Config is invalid");
  });

  it("says which thinking level actually runs when the model rejects the configured one", async () => {
    await render(channel({ modelProvider: "openai", modelId: "gpt-5", thinkingLevel: "high" }), {
      ...META,
      thinkingLevels: { ...META.thinkingLevels, "openai:gpt-5": ["off", "low"] },
    });

    expect(field("Thinking level").textContent).toContain("Config is invalid, using low");
    expect(field("Model").textContent).not.toContain("Config is invalid");
  });

  it("says which tools actually run once names disappear", async () => {
    await render(channel({ toolNames: ["bash", "gone"] }));

    expect(field("Tool set").textContent).toContain("Config is invalid, using bash");
  });

  it("keeps quiet about tool names while the catalog is still loading", async () => {
    const element: ReactElement = createElement(ChannelExecutionConfig, {
      channel: channel({ toolNames: ["bash", "gone"] }),
      modelMeta: META,
      availableTools: [],
      toolsLoading: true,
      toolsError: null,
      workspaceCwds: ["/work/team"],
      workspaceBroken: false,
      onRetryTools: () => {},
      onChange,
    });
    await act(async () => {
      root.render(createElement(I18nProvider, null, element));
    });

    expect(field("Tool set").textContent).not.toContain("Config is invalid");
  });

  it("says which sandbox tier actually runs when the stored value is not one of the two", async () => {
    await render(channel({ sandboxPolicy: { mode: "workspace-write", approval: "ask" } }));

    expect(field("Sandbox mode").textContent).toContain("Config is invalid, using Auto-deny risky actions");
  });

  it("offers the recent working directories and saves the picked one", async () => {
    await render();

    click(button(field("Working directory"), "/work/team"));
    click(button(field("Working directory"), "/work/other"));

    expect(onChange).toHaveBeenCalledWith({ workspaceId: "/work/other" });
  });
});
