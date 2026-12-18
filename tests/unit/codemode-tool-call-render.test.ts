// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import type { ToolCallContent, ToolResultMessage } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const SCRIPT = [
  'const data = await tools.read({ path: "a.ts" });',
  "const total = data.length + 1;",
  "return total;",
].join("\n");

const CALL: ToolCallContent = {
  type: "toolCall",
  toolCallId: "call-1",
  toolName: "codemode",
  input: { code: SCRIPT, description: "Read data and count totals" },
} as unknown as ToolCallContent;

function result(text: string, details?: unknown, extra?: Partial<ToolResultMessage>): ToolResultMessage {
  return {
    role: "toolResult",
    toolCallId: "call-1",
    content: [{ type: "text", text }],
    ...(details !== undefined ? { details } : {}),
    ...extra,
  };
}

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

async function renderCall(toolResult: ToolResultMessage | undefined, locale: "en" | "zh" = "en"): Promise<void> {
  window.localStorage.setItem("pi-locale", locale);
  act(() => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(BlockView, {
          block: CALL,
          toolResults: toolResult ? new Map([[toolResult.toolCallId, toolResult]]) : undefined,
          cwd: "/repo",
        }),
      ),
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
}

async function expandRow(): Promise<void> {
  const row = container.querySelector<HTMLElement>(".tool-row");
  expect(row).not.toBeNull();
  await act(async () => {
    row?.click();
  });
}

function text(): string {
  return container.textContent ?? "";
}

describe("the codemode tool call block", () => {
  it("shows the highlighted script, output, nested calls and truncated output path", async () => {
    await renderCall(
      result("Script completed\nWall time 0.2 seconds\nOutput:\ndone: 41", {
        fullOutputPath: "/tmp/pi-codemode/out.txt",
        calls: [
          {
            id: "call-1/0",
            name: "read",
            args: '{"path":"a.ts"}',
            status: "ok",
            durationMs: 1200,
            cost: 0.0012,
          },
          {
            id: "call-1/1",
            name: "bash",
            args: '{"command":"pnpm test"}',
            status: "error",
            durationMs: 340,
            error: "boom",
          },
        ],
      }),
    );

    expect(text()).toContain("Codemode");
    expect(text()).toContain("Read data and count totals");
    expect(text()).not.toContain("done: 41");

    await expandRow();

    expect(text()).toContain('const data = await tools.read({ path: "a.ts" });');
    const script = container.querySelector<HTMLElement>('[data-language="javascript"]');
    expect(script?.textContent).toContain('const data = await tools.read({ path: "a.ts" });');
    expect(
      Array.from(script?.querySelectorAll<HTMLElement>('[data-token="keyword"]') ?? []).some(
        (node) => node.textContent === "const",
      ),
    ).toBe(true);
    expect(text()).toContain("done: 41");
    expect(text()).toContain("read");
    expect(text()).toContain('{"path":"a.ts"}');
    expect(text()).toContain("Completed");
    expect(text()).toContain("1.2s");
    expect(text()).toContain("$0.0012");
    expect(text()).toContain("bash");
    expect(text()).toContain("Failed");
    expect(text()).toContain("340ms");
    expect(text()).toContain("boom");
    expect(text()).toContain("Full output: /tmp/pi-codemode/out.txt");
    expect(container.querySelector('[data-status="error"]')?.textContent).toContain("boom");
  });

  it("shows no output for an empty script result", async () => {
    await renderCall(result("(no output)"));

    await expandRow();

    expect(text()).toContain("No output");
  });

  it("renders codemode labels in Chinese", async () => {
    await renderCall(
      result("Script completed\nOutput:\ndone", {
        fullOutputPath: "/tmp/pi-codemode/out.txt",
        calls: [
          { id: "call-1/0", name: "read", args: "{}", status: "ok" },
          { id: "call-1/1", name: "bash", args: "{}", status: "error", error: "boom" },
        ],
      }),
      "zh",
    );

    await expandRow();

    expect(text()).toContain("代码模式");
    expect(text()).toContain("已完成");
    expect(text()).toContain("失败");
    expect(text()).toContain("完整输出：/tmp/pi-codemode/out.txt");
  });

  it("folds a long output behind the expand mask and reveals it on click", async () => {
    const longOutput = Array.from({ length: 120 }, (_, index) => `line-${index}`).join("\n");
    const originalGetClientRects = HTMLElement.prototype.getClientRects;
    const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    const originalScrollHeight = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight");

    HTMLElement.prototype.getClientRects = () => [{ width: 500, height: 1200 }] as unknown as DOMRectList;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 1200 });

    try {
      await renderCall(result(`Script completed\nOutput:\n${longOutput}`));
      await expandRow();

      const clip = container.querySelector<HTMLElement>(".shell-output__clip");
      expect(clip?.dataset.collapsed).toBe("true");
      expect(container.querySelector(".shell-output__mask")).not.toBeNull();

      await act(async () => {
        container.querySelector<HTMLButtonElement>(".shell-output__mask")?.click();
      });

      expect(container.querySelector(".shell-output__mask")).toBeNull();
      expect(container.querySelector<HTMLElement>(".shell-output__clip")?.dataset.collapsed).toBe("false");
      expect(text()).toContain("line-119");
    } finally {
      HTMLElement.prototype.getClientRects = originalGetClientRects;
      if (scrollHeightDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollHeight", scrollHeightDescriptor);
      else delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
      if (originalScrollHeight) Object.defineProperty(Element.prototype, "scrollHeight", originalScrollHeight);
    }
  });
});
