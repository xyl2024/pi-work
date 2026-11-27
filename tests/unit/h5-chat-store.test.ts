import { describe, expect, it, vi } from "vitest";

import {
  createH5ChatStore,
  type H5ChatAdapter,
  type H5ChatStatus,
} from "@/lib/client/h5-chat-store";

class FakeAdapter implements H5ChatAdapter {
  prompts: { instanceId: string; text: string }[] = [];
  aborts: string[] = [];
  models: { instanceId: string; provider: string; modelId: string }[] = [];
  statusCalls: string[] = [];
  nextStatus: H5ChatStatus = {
    running: false,
    phase: null,
    queuedFollowUps: 0,
    sessionId: null,
  };
  promptError: Error | null = null;

  status(instanceId: string): Promise<H5ChatStatus> {
    this.statusCalls.push(instanceId);
    return Promise.resolve(this.nextStatus);
  }

  prompt(instanceId: string, text: string): Promise<void> {
    this.prompts.push({ instanceId, text });
    if (this.promptError) return Promise.reject(this.promptError);
    this.nextStatus = { ...this.nextStatus, running: true, phase: "streaming", sessionId: "s1" };
    return Promise.resolve();
  }

  abort(instanceId: string): Promise<void> {
    this.aborts.push(instanceId);
    this.nextStatus = { ...this.nextStatus, running: false, phase: null };
    return Promise.resolve();
  }

  setModel(instanceId: string, model: { provider: string; modelId: string }): Promise<void> {
    this.models.push({ instanceId, ...model });
    return Promise.resolve();
  }
}

describe("h5 chat store", () => {
  it("starts idle and sends through the adapter", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    expect(store.getState()).toEqual({
      phase: "idle",
      queuedFollowUps: 0,
      sending: false,
      error: null,
    });

    const pending = store.send("hello");
    expect(store.getState().sending).toBe(true);
    await pending;

    expect(adapter.prompts).toEqual([{ instanceId: "inst-1", text: "hello" }]);
    expect(store.getState()).toEqual({
      phase: "streaming",
      queuedFollowUps: 0,
      sending: false,
      error: null,
    });
  });

  it("reflects an idle status after the turn ends", () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    store.applyStatus({ running: true, phase: "streaming", queuedFollowUps: 2, sessionId: "s1" });
    expect(store.getState().phase).toBe("streaming");
    expect(store.getState().queuedFollowUps).toBe(2);

    store.applyStatus({ running: false, phase: null, queuedFollowUps: 0, sessionId: "s1" });
    expect(store.getState().phase).toBe("idle");
    expect(store.getState().queuedFollowUps).toBe(0);
  });

  it("aborts through the adapter and drops back to idle", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");
    store.applyStatus({ running: true, phase: "streaming", queuedFollowUps: 0, sessionId: "s1" });

    await store.abort();

    expect(adapter.aborts).toEqual(["inst-1"]);
    expect(store.getState().phase).toBe("idle");
  });

  it("surfaces a failed send as an error and stays idle", async () => {
    const adapter = new FakeAdapter();
    adapter.promptError = new Error("network down");
    const store = createH5ChatStore(adapter, "inst-1");

    await store.send("hello");

    expect(store.getState()).toEqual({
      phase: "idle",
      queuedFollowUps: 0,
      sending: false,
      error: "network down",
    });
  });

  it("notifies subscribers when state changes", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    await store.send("hello");
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    const calls = listener.mock.calls.length;
    store.applyStatus({ running: false, phase: null, queuedFollowUps: 0, sessionId: "s1" });
    expect(listener.mock.calls.length).toBe(calls);
  });

  it("sends a model switch for the page instance", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    await store.selectModel({ provider: "openai", modelId: "gpt-5" });

    expect(adapter.models).toEqual([
      { instanceId: "inst-1", provider: "openai", modelId: "gpt-5" },
    ]);
    expect(store.getState().error).toBeNull();
  });
});
