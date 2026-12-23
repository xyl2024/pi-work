// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SlashResource } from "@/lib/shared/slash-commands";
import { baseDesktopSnapshot, chatWindowElement, staticSessionSource } from "./support/chat-window-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const skill = (name: string): SlashResource => ({
  source: "skill",
  name,
  command: `skill:${name}`,
  description: `${name} description`,
  path: `/tmp/${name}/SKILL.md`,
});

let container: HTMLDivElement;
let root: Root;
let slashCommands: SlashResource[];
let slashRequests: number;
let failRemaining: number;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => {
  window.localStorage.clear();
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  slashCommands = [skill("code-review")];
  slashRequests = 0;
  failRemaining = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("/api/slash-commands")) {
      slashRequests += 1;
      if (failRemaining > 0) {
        failRemaining -= 1;
        return json({ error: "boom" }, 500);
      }
      return json({ commands: slashCommands });
    }
    return json({});
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(): Promise<void> {
  await act(async () => {
    root.render(chatWindowElement(staticSessionSource(baseDesktopSnapshot())));
  });
  await flush();
}

function typeInto(text: string): void {
  const field = container.querySelector("textarea");
  if (!field) throw new Error("textarea not rendered");
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  if (text === "") {
    act(() => {
      valueSetter?.call(field, "");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return;
  }
  for (let end = 1; end <= text.length; end += 1) {
    const next = text.slice(0, end);
    act(() => {
      valueSetter?.call(field, next);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
}

describe("slash command skills after a failed load", () => {
  it("retries the slash command request when the menu opens", async () => {
    failRemaining = 1;
    await mount();
    expect(slashRequests).toBe(1);

    typeInto("/");
    await flush();

    expect(container.textContent).toContain("/skill:code-review");
  });

  it("picks up skills added after mount the next time the menu opens", async () => {
    await mount();
    typeInto("/");
    await flush();
    expect(container.textContent).toContain("/skill:code-review");
    expect(container.textContent).not.toContain("/skill:tdd");

    slashCommands = [skill("code-review"), skill("tdd")];
    typeInto("");
    typeInto("/tdd");
    await flush();

    expect(container.textContent).toContain("/skill:tdd");
  });
});
