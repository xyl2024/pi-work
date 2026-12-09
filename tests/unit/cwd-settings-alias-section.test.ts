// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { AliasSection } from "@/components/cwd-settings/sections/AliasSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CWD = "/repo/pi-work";
const MAX_LENGTH = 100;

let container: HTMLDivElement;
let root: Root;
let posts: Array<{ cwd: string; alias: string | null }>;

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function aliasInput(): HTMLInputElement {
  const element = container.querySelector<HTMLInputElement>("input");
  if (!element) throw new Error("alias input not rendered");
  return element;
}

function type(value: string): void {
  const input = aliasInput();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setter) throw new Error("no value setter");
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(async () => {
  posts = [];
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/cwd-aliases")) {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)) as { cwd: string; alias: string | null });
        return Promise.resolve(json({ success: true }));
      }
      return Promise.resolve(json({}));
    }
    return Promise.resolve(json({}));
  });
  vi.useFakeTimers();

  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(ToastProvider, null, createElement(AliasSection, { cwd: CWD })),
      ),
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("cwd settings alias section", () => {
  it("treats the maximum length as a neutral hint instead of an error", async () => {
    const longest = "a".repeat(MAX_LENGTH);

    await act(async () => {
      type(longest);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(aliasInput().value).toBe(longest);
    expect(aliasInput().getAttribute("aria-invalid")).toBeNull();
    expect(container.querySelector("[role='alert']")).toBeNull();
    expect(container.textContent).toContain(`${MAX_LENGTH}/${MAX_LENGTH}`);
    expect(posts).toEqual([{ cwd: CWD, alias: longest }]);
  });

  it("keeps the clear hint below the limit", async () => {
    await act(async () => {
      type("short");
    });

    expect(container.textContent).toContain("Leave empty to clear the alias");
    expect(container.textContent).not.toContain(`${MAX_LENGTH}/${MAX_LENGTH}`);
  });
});
