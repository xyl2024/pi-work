// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { SessionsSection } from "@/components/cwd-settings/sections/SessionsSection";
import type { SessionSearchPagedResult, Workspace } from "@/lib/shared/types";

const log = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("@/lib/client/cwd-settings-panel-opener", () => ({
  closeCwdSettingsPanel: () => {
    log.calls.push("close");
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE: Workspace = {
  cwd: "/repo/demo",
  lastUsed: "2026-01-02T00:00:00.000Z",
  totalSessions: 42,
  runningCount: 3,
  firstMessage: "hello",
};

function row(id: string, name: string, extra: Partial<SessionSearchPagedResult> = {}): SessionSearchPagedResult {
  return {
    path: `/sessions/${id}.jsonl`,
    id,
    cwd: WORKSPACE.cwd,
    name,
    created: "2026-01-01T00:00:00.000Z",
    modified: new Date().toISOString(),
    messageCount: 4,
    firstMessage: `${name} first message`,
    running: false,
    matchCount: 1,
    snippet: "",
    matchLocation: "content",
    ...extra,
  };
}

function pageBody(sessions: unknown[], nextCursor: string | null = null): string {
  return JSON.stringify({ sessions, nextCursor });
}

function rowWithoutSnippet(id: string, name: string): Record<string, unknown> {
  const data: Record<string, unknown> = { ...row(id, name) };
  delete data.snippet;
  return data;
}

let container: HTMLDivElement;
let root: Root;
let requested: string[];

beforeEach(() => {
  log.calls = [];
  requested = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

function stubFetch(handler: (url: string) => Response | Promise<Response>): void {
  vi.stubGlobal("fetch", async (url: string) => {
    requested.push(url);
    return handler(url);
  });
}

async function render(element: ReactElement): Promise<void> {
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
}

function renderSection(onSelectSession: (session: { id: string }) => void = () => {}): Promise<void> {
  return render(
    createElement(SessionsSection, {
      cwd: WORKSPACE.cwd,
      workspace: WORKSPACE,
      onSelectSession: onSelectSession as never,
    }),
  );
}

function text(): string {
  return container.textContent ?? "";
}

function buttonByText(label: string): HTMLButtonElement {
  const match = [...container.querySelectorAll("button")].find((button) => (button.textContent ?? "").includes(label));
  if (!match) throw new Error(`no button labelled ${label}`);
  return match as HTMLButtonElement;
}

describe("cwd settings sessions section", () => {
  it("shows how many sessions the project has and how many run", async () => {
    stubFetch(() => new Response(pageBody([row("s1", "First session")]), { status: 200 }));

    await renderSection();

    expect(text()).toContain("42");
    expect(text()).toContain("3");
  });

  it("lists the sessions of the project", async () => {
    stubFetch(() => new Response(pageBody([row("s1", "First session"), row("s2", "Second session")]), { status: 200 }));

    await renderSection();

    expect(requested[0]).toContain("cwd=%2Frepo%2Fdemo");
    expect(requested[0]).toContain("limit=20");
    expect(text()).toContain("First session");
    expect(text()).toContain("Second session");
  });

  it("shows an empty state when the project has no sessions", async () => {
    stubFetch(() => new Response(pageBody([]), { status: 200 }));

    await renderSection();

    expect(text()).toContain("No sessions yet");
  });

  it("shows the failure and loads again on retry", async () => {
    let calls = 0;
    stubFetch(() => {
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ error: "session index broken" }), { status: 500 })
        : new Response(pageBody([row("s1", "Recovered session")]), { status: 200 });
    });

    await renderSection();
    expect(text()).toContain("session index broken");

    await act(async () => {
      buttonByText("Retry").click();
    });

    expect(text()).toContain("Recovered session");
  });

  it("closes the panel before opening the picked session", async () => {
    stubFetch(() => new Response(pageBody([row("s1", "First session")]), { status: 200 }));
    const picked: string[] = [];

    await renderSection((session) => {
      log.calls.push("select");
      picked.push(session.id);
    });

    await act(async () => {
      buttonByText("First session").click();
    });

    expect(picked).toEqual(["s1"]);
    expect(log.calls).toEqual(["close", "select"]);
  });

  it("searches by query after the debounce", async () => {
    stubFetch(() => new Response(pageBody([row("s1", "First session")]), { status: 200 }));

    await renderSection();

    const input = container.querySelector("input");
    if (!input) throw new Error("no search input");

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "needle");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });

    expect(requested.at(-1)).toContain("q=needle");
  });

  it("keeps rendering while the first search request is still pending", async () => {
    stubFetch((url) => {
      if (url.includes("q=")) return new Promise<Response>(() => {});
      return new Response(pageBody([rowWithoutSnippet("s1", "First session")]), { status: 200 });
    });

    await renderSection();
    expect(text()).toContain("First session");

    const input = container.querySelector("input");
    if (!input) throw new Error("no search input");

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "needle");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });

    expect(text()).toContain("Loading sessions...");
  });
});
