// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ChannelExecutionConfig } from "@/components/panels/channels/ChannelExecutionConfig";
import type { ChannelRecord } from "@/lib/shared/channels/types";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const META: SchedulerModelMeta = {
  modelList: [
    { id: "claude-sonnet", name: "Sonnet", provider: "anthropic" },
    { id: "gpt-5", name: "GPT-5", provider: "openai" },
  ],
  thinkingLevels: { "anthropic:claude-sonnet": ["low", "high"] },
  thinkingLevelMaps: {},
  defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
};

function channel(overrides: Partial<ChannelRecord> = {}): ChannelRecord {
  return {
    id: "channel-1",
    name: "频道",
    provider: "wechat",
    status: "connected",
    workspaceId: null,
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

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

async function render(element: ReactElement): Promise<string> {
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
  return container.textContent ?? "";
}

describe("ChannelExecutionConfig", () => {
  it("shows the channel defaults as the two sandbox tiers, all tools and the default model", async () => {
    const text = await render(
      createElement(ChannelExecutionConfig, { channel: channel(), modelMeta: META, workspace: "…/project" }),
    );

    expect(text).toContain("Execution config");
    expect(text).toContain("…/project");
    expect(text).toContain("All tools");
    expect(text).toContain("Auto-deny risky actions");
    expect(text).toContain("Default (now: Sonnet)");
    expect(text).not.toContain("Not set");
  });

  it("shows the configured model, thinking level, tools and sandbox tier", async () => {
    const text = await render(
      createElement(ChannelExecutionConfig, {
        channel: channel({
          modelProvider: "openai",
          modelId: "gpt-5",
          thinkingLevel: "high",
          toolNames: ["read", "bash"],
          sandboxPolicy: { mode: "full-access", approval: "never" },
        }),
        modelMeta: META,
        workspace: "…/project",
      }),
    );

    expect(text).toContain("GPT-5");
    expect(text).toContain("high");
    expect(text).toContain("read, bash");
    expect(text).toContain("Full access");
    expect(text).not.toContain("Default (now:");
    expect(text).not.toContain("All tools");
  });

  it("falls back to a bare default label when no default model is known", async () => {
    const text = await render(
      createElement(ChannelExecutionConfig, {
        channel: channel(),
        modelMeta: { ...META, defaultModel: null },
        workspace: "…/project",
      }),
    );

    expect(text).toContain("Default");
    expect(text).not.toContain("Default (now:");
  });
});
