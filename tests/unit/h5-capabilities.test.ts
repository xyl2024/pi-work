// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ThinkingLevelOption } from "@/lib/shared/thinking-level-utils";

import { ChatInput } from "@/components/chat/ChatInput";
import { I18nProvider } from "@/hooks/useI18n";
import { createH5SessionSource, type H5SessionPort } from "@/lib/client/h5-session-source";
import { defaultH5Config } from "@/lib/shared/h5-config";
import { deriveH5Surface } from "@/lib/shared/h5-surface";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const surface = deriveH5Surface(defaultH5Config());

function h5Port(): H5SessionPort {
  return {
    streamingKey: "instance-1",
    surface,
    history: async () => ({ messages: [], entryIds: [], sessionId: "s1" }),
    status: async () => ({ running: false, phase: null, queuedFollowUps: 0, sessionId: "s1" }),
    models: async () => ({ modelList: [], current: null }),
    bind: async () => {},
    createSession: async () => "s1",
    prompt: async () => {},
    abort: async () => {},
    setModel: async () => {},
    resolvePermission: async () => true,
    subscribeEvents: () => () => {},
  };
}

describe("h5 unsupported capabilities", () => {
  it("does not carry the dials the h5 channel cannot offer", () => {
    const source = createH5SessionSource(h5Port());

    expect(source.selectThinkingLevel).toBeUndefined();
    expect(source.selectTools).toBeUndefined();
    expect(source.ensureTools).toBeUndefined();
    expect(source.setPermissionMode).toBeUndefined();
    expect(source.navigate).toBeUndefined();
    expect(source.compact).toBeUndefined();
  });

  it("keeps the thinking level fixed to the one the surface was configured with", () => {
    const port = { ...h5Port(), surface: { ...surface, session: { ...surface.session, thinkingLevel: "high" } } };
    const source = createH5SessionSource(port);

    expect(source.getState().thinkingLevel).toBe("high");
  });
});

describe("composer entries without the capability", () => {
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

  function renderInput(onThinkingLevelChange?: (level: ThinkingLevelOption) => void) {
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ChatInput, {
            onSend: () => undefined,
            onAbort: () => undefined,
            isStreaming: false,
            thinkingLevel: "high",
            onThinkingLevelChange,
          }),
        ),
      );
    });
  }

  function toolsButton(): Element | null {
    return container.querySelector('[aria-label="Tools"]');
  }

  function thinkingPicker(): Element | null {
    return container.querySelector('[aria-label^="Thinking level"]');
  }

  it("hides the tools picker and the thinking picker", () => {
    renderInput();

    expect(toolsButton()).toBeNull();
    expect(thinkingPicker()).toBeNull();
    expect(container.textContent).not.toContain("Tools");
  });

  it("shows the thinking entry when the source carries the capability", () => {
    renderInput(() => undefined);

    expect(container.textContent).toContain("Thinking level");
  });
});
