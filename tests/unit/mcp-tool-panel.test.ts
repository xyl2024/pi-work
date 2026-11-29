// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useI18n", () => ({
  useI18n: () => ({ t: (s: string) => s }),
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ isDark: false }),
}));

vi.mock("@/hooks/useMonacoLoader", () => ({
  useMonacoLoader: () => ({
    monaco: null,
    loading: false,
    error: null,
    retry: () => {},
  }),
}));

vi.mock("@/lib/client/mcp-panel", () => ({
  useMcpPanel: () => ({ view: { toolRuns: {} } }),
  toolRunKey: (serverId: string, toolName: string) => `${serverId}:${toolName}`,
  runMcpTool: vi.fn(),
}));

vi.mock("@/components/main-view/MainViewButtons", () => ({
  MainViewPrimaryButton: (props: Record<string, unknown>) =>
    h("button", props),
}));

import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { McpToolTestPanel } from "@/components/panels/mcp/McpToolTestPanel";
import type { McpToolInfo } from "@/lib/client/mcp-io";

const tool: McpToolInfo = {
  name: "echo",
  description: null,
  inputSchema: { type: "object", properties: {} },
};

describe("McpToolTestPanel", () => {
  const errors: unknown[] = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args);
    });

  afterEach(() => {
    errors.length = 0;
  });

  it("renders without a tool run", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container, {
      onUncaughtError: (error: unknown) => {
        errors.push(error);
      },
    });
    root.render(h(McpToolTestPanel, { serverId: "s1", tool }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors).toEqual([]);
  });
});
