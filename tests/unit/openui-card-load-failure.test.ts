// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@/hooks/useI18n";

vi.mock("@openuidev/react-ui/genui-lib", () => {
  throw new Error("chunk load failed");
});

import { OpenUiCard } from "@/components/renderers/OpenUiCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

async function settle(): Promise<void> {
  for (let tick = 0; tick < 100; tick += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    if (container.querySelector('[data-openui-card-state="failed"]') !== null) break;
  }
}

describe("the interface card when its runtime cannot load", () => {
  it("shows the one-line failure instead of a permanent skeleton", async () => {
    await act(async () => {
      root.render(createElement(I18nProvider, null, createElement(OpenUiCard, { program: "root = Stack([1])" })));
    });
    await settle();

    expect(container.textContent).toContain("This card could not be displayed");
    expect(container.querySelector('[data-openui-card-state="skeleton"]')).toBeNull();
    expect(container.textContent).not.toContain("chunk load failed");
  });
});
