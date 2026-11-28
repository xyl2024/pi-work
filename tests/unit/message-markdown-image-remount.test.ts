// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@/hooks/useI18n";
import { MessageView } from "@/components/chat/MessageView";
import type { AssistantMessage } from "@/lib/shared/types";

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: () => {} }) }));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const CWD = "/home/me/proj";

function assistantWith(markdown: string): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text: markdown }],
    model: "m",
    provider: "p",
  };
}

interface HarnessProps {
  message: AssistantMessage;
  cwd?: string | null;
}

const controls: { bump: () => void } = { bump: () => {} };

function Harness({ message, cwd }: HarnessProps) {
  const [, setTick] = useState(0);
  useEffect(() => {
    controls.bump = () => setTick((t) => t + 1);
  }, []);
  return createElement(MessageView, {
    message,
    cwd,
    onSendPrompt: { send: () => {}, fill: () => {} },
  });
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderHarness(props: HarnessProps) {
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(Harness, props)));
  });
  await act(async () => {});
}

describe("markdown image across parent re-renders", () => {
  it("keeps the same img element", async () => {
    await renderHarness({ message: assistantWith("![shot](/api/files/tmp/a.png?type=read)") });
    const first = container.querySelector("img");
    expect(first).not.toBeNull();

    await act(async () => controls.bump());
    await act(async () => {});

    expect(container.querySelector("img")).toBe(first);
  });
});

describe("markdown image src resolution", () => {
  it("resolves an absolute path to the file api", async () => {
    await renderHarness({ message: assistantWith("![shot](/home/me/proj/shot.png)"), cwd: CWD });
    expect(container.querySelector("img")?.getAttribute("src"))
      .toBe("/api/files/home/me/proj/shot.png?type=read");
  });

  it("resolves a relative path against the session cwd", async () => {
    await renderHarness({ message: assistantWith("![shot](./docs/shot.png)"), cwd: CWD });
    expect(container.querySelector("img")?.getAttribute("src"))
      .toBe("/api/files/home/me/proj/docs/shot.png?type=read");
  });

  it("leaves a web url untouched", async () => {
    await renderHarness({ message: assistantWith("![shot](https://example.com/a.png)"), cwd: CWD });
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://example.com/a.png");
  });
});
