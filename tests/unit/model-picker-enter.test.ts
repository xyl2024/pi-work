// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ModelPickerModal } from "@/components/chat/ModelPickerModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

Element.prototype.scrollIntoView ??= () => {};

const modelList = [
  { id: "gpt-4o", name: "GPT-4o", provider: "openai" },
  { id: "claude-4", name: "Claude 4", provider: "anthropic" },
];

describe("ModelPickerModal", () => {
  let container: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
  });

  function renderModal(model: { provider: string; modelId: string }) {
    const onModelChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ModelPickerModal, {
            open: true,
            model,
            modelList,
            onModelChange,
            onClose: () => undefined,
          }),
        ),
      );
    });
    return { onModelChange };
  }

  it("focuses the search input as soon as the portal mounts", () => {
    renderModal({ provider: "unknown", modelId: "local-model" });
    expect(document.activeElement?.tagName).toBe("INPUT");
  });

  it("selects the highlighted model on Enter instead of leaving it to the composer", async () => {
    const { onModelChange } = renderModal({ provider: "unknown", modelId: "local-model" });
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(r));
    });
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(onModelChange).toHaveBeenCalledWith("openai", "gpt-4o");
  });
});
