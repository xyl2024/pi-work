// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesktopSessionSnapshot } from "@/lib/client/desktop-session-source";
import { buildSessionContext } from "@/lib/server/sessions/reader";
import { MODEL_RETRY_ENTRY_TYPE, buildModelRetryEntryData } from "@/lib/shared/model-retry";
import type { SessionSource } from "@/lib/shared/session-source";
import type { AgentMessage } from "@/lib/shared/types";
import { baseDesktopSnapshot, chatWindowElement, staticSessionSource } from "./support/chat-window-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const created: string[] = [];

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
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeSource(overrides: Partial<DesktopSessionSnapshot>) {
  return staticSessionSource(baseDesktopSnapshot({ sessionId: "s1", ...overrides }));
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function rejectedSession() {
  const dir = mkdtempSync(path.join(tmpdir(), "pi-work-retry-refresh-"));
  created.push(dir);
  const sm = SessionManager.create(dir, dir);
  sm.appendMessage({ role: "user", content: [{ type: "text", text: "hello" }], timestamp: 1_000 } as never);
  sm.appendMessage({
    role: "assistant",
    content: [],
    api: "test-api",
    provider: "test-provider",
    model: "test-model",
    stopReason: "error",
    errorMessage: "rate limited",
    timestamp: 2_000,
  } as never);
  sm.appendCustomEntry(
    MODEL_RETRY_ENTRY_TYPE,
    buildModelRetryEntryData({ attempt: 1, maxAttempts: 3, delayMs: 60_000, errorMessage: "rate limited" }),
  );
  return buildSessionContext(sm.getEntries() as never, sm.getLeafId());
}

async function mount(source: SessionSource) {
  await act(async () => {
    root.render(chatWindowElement(source));
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function visibleText(): string {
  return container.textContent ?? "";
}

describe("model request retry across a session reload", () => {
  it("keeps the countdown running when the session is reloaded while the retry is still scheduled", async () => {
    const context = rejectedSession();
    const retry = context.modelRetries?.[0];
    if (!retry) throw new Error("expected a persisted model retry entry");
    const replay = {
      retry: { ...retry, timestamp: Date.now() },
      beforeMessageIndex: context.messages.length,
      settled: false,
    };
    const source = makeSource({
      messages: context.messages,
      entryIds: context.entryIds,
      entryTimestamps: context.entryTimestamps,
      modelRetries: context.modelRetries,
      liveModelRetries: [replay],
      running: true,
      streaming: true,
      agentPhase: { kind: "waiting_model" },
    });

    await mount(source);

    expect(visibleText()).toContain("Waiting to retry model request");
    expect(visibleText()).not.toContain("Model request retry cancelled");
  });

  it("keeps a cancelled retry above the message sent after it", async () => {
    const context = rejectedSession();
    const nextUser: AgentMessage = { role: "user", content: "try again", timestamp: 3_000 } as AgentMessage;
    const source = makeSource({
      messages: [...context.messages, nextUser],
      entryIds: context.entryIds,
      entryTimestamps: context.entryTimestamps,
      modelRetries: context.modelRetries,
      running: true,
      streaming: true,
      agentPhase: { kind: "waiting_model" },
    });

    await mount(source);

    const text = visibleText();
    expect(text).toContain("Model request retry cancelled");
    expect(text.indexOf("Model request retry cancelled")).toBeLessThan(text.indexOf("try again"));
  });
});
