import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { buildSessionContext } from "@/lib/server/sessions/reader";
import { MODEL_RETRY_ENTRY_TYPE, buildModelRetryEntryData } from "@/lib/shared/model-retry";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pi-work-model-retry-"));
  created.push(root);
  return root;
}

function newSession(): SessionManager {
  const dir = tempDir();
  return SessionManager.create(dir, dir);
}

function appendUser(sm: SessionManager, timestamp: number): void {
  sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp } as never);
}

function appendAssistant(sm: SessionManager, timestamp: number, error?: string): void {
  sm.appendMessage({
    role: "assistant",
    content: error ? [] : [{ type: "text", text: "ok" }],
    api: "test-api",
    provider: "test-provider",
    model: "test-model",
    stopReason: error ? "error" : "stop",
    ...(error ? { errorMessage: error } : {}),
    timestamp,
  } as never);
}

function appendRetry(sm: SessionManager, attempt: number, errorMessage: string): string {
  return sm.appendCustomEntry(
    MODEL_RETRY_ENTRY_TYPE,
    buildModelRetryEntryData({ attempt, maxAttempts: 3, delayMs: 1000, errorMessage }),
  );
}

describe("model_retry entries on disk", () => {
  it("hides the failed attempts a retry replaced and anchors each retry before the next visible message", () => {
    const sm = newSession();
    appendUser(sm, 100);
    appendAssistant(sm, 200, "rate limited");
    const firstRetry = appendRetry(sm, 1, "rate limited");
    appendAssistant(sm, 300, "rate limited");
    const secondRetry = appendRetry(sm, 2, "rate limited");
    appendAssistant(sm, 400);

    const context = buildSessionContext(sm.getEntries() as never, sm.getLeafId());

    expect(context.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(context.entryIds).toHaveLength(2);
    expect(context.modelRetries).toEqual([
      {
        entryId: firstRetry,
        attempt: 1,
        maxAttempts: 3,
        delayMs: 1000,
        errorMessage: "rate limited",
        timestamp: expect.any(Number),
        beforeMessageEntryId: context.entryIds[1],
      },
      {
        entryId: secondRetry,
        attempt: 2,
        maxAttempts: 3,
        delayMs: 1000,
        errorMessage: "rate limited",
        timestamp: expect.any(Number),
        beforeMessageEntryId: context.entryIds[1],
      },
    ]);
  });

  it("keeps a final failed attempt visible when no retry follows it", () => {
    const sm = newSession();
    appendUser(sm, 100);
    appendAssistant(sm, 200, "bad request");

    const context = buildSessionContext(sm.getEntries() as never, sm.getLeafId());

    expect(context.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(context.modelRetries).toEqual([]);
  });

  it("hides the failed attempt when a retry is the last entry on the path and leaves the retry trailing", () => {
    const sm = newSession();
    appendUser(sm, 100);
    appendAssistant(sm, 200, "rate limited");
    const retry = appendRetry(sm, 1, "rate limited");

    const context = buildSessionContext(sm.getEntries() as never, sm.getLeafId());

    expect(context.messages.map((message) => message.role)).toEqual(["user"]);
    expect(context.modelRetries).toEqual([
      {
        entryId: retry,
        attempt: 1,
        maxAttempts: 3,
        delayMs: 1000,
        errorMessage: "rate limited",
        timestamp: expect.any(Number),
      },
    ]);
  });

  it("ignores malformed retry entries", () => {
    const sm = newSession();
    appendUser(sm, 100);
    appendAssistant(sm, 200, "rate limited");
    sm.appendCustomEntry(MODEL_RETRY_ENTRY_TYPE, { version: 1, attempt: 0 });

    const context = buildSessionContext(sm.getEntries() as never, sm.getLeafId());

    expect(context.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(context.modelRetries).toEqual([]);
  });
});
