// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { ApiKeyDetail } from "@/components/settings/models-config/runtime";
import type { ApiKeyProvider } from "@/components/settings/models-config/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const provider: ApiKeyProvider = {
  id: "openai",
  displayName: "OpenAI",
  configured: false,
  modelCount: 3,
};

let container: HTMLDivElement;
let root: Root;
let posted: unknown[];
let refreshed: number;

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function keyInput(): HTMLInputElement {
  const element = container.querySelector<HTMLInputElement>("input");
  if (!element) throw new Error("api key input not rendered");
  return element;
}

function type(value: string): void {
  const input = keyInput();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setter) throw new Error("no value setter");
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(async () => {
  posted = [];
  refreshed = 0;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/auth/api-key/")) {
      posted.push(JSON.parse(String(init?.body)) as unknown);
      return Promise.resolve(json({ success: true }));
    }
    return Promise.resolve(json({}));
  });

  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(ApiKeyDetail, {
            provider,
            onRefresh: () => {
              refreshed += 1;
            },
          }),
        ),
      ),
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("api key provider page", () => {
  it("offers no save button", () => {
    const labels = [...container.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
    expect(labels.some((label) => /保存|save/i.test(label))).toBe(false);
  });

  it("submits the key when the field loses focus", async () => {
    await act(async () => {
      type("sk-test");
      keyInput().focus();
    });
    await act(async () => {
      keyInput().blur();
    });

    expect(posted).toEqual([{ apiKey: "sk-test" }]);
    expect(refreshed).toBe(1);
    expect(keyInput().value).toBe("");
  });

  it("submits the key on Enter", async () => {
    await act(async () => {
      type("sk-enter");
    });
    await act(async () => {
      keyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });

    expect(posted).toEqual([{ apiKey: "sk-enter" }]);
  });
});
