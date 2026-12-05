import { describe, expect, it, vi } from "vitest";

import {
  H5RequestError,
  createH5ChatStore,
  type H5ChatAdapter,
  type H5ChatStatus,
  type H5PermissionDecision,
} from "@/lib/client/h5-chat-store";
import { H5_PERMISSION_GATE_TIMEOUT_MS } from "@/lib/shared/h5-limits";

class FakeAdapter implements H5ChatAdapter {
  prompts: { instanceId: string; text: string }[] = [];
  aborts: string[] = [];
  models: { instanceId: string; provider: string; modelId: string }[] = [];
  statusCalls: string[] = [];
  permissions: { instanceId: string; toolCallId: string; decision: H5PermissionDecision }[] = [];
  permissionError: Error | null = null;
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

  permission(
    instanceId: string,
    toolCallId: string,
    decision: H5PermissionDecision,
  ): Promise<boolean> {
    this.permissions.push({ instanceId, toolCallId, decision });
    if (this.permissionError) return Promise.reject(this.permissionError);
    return Promise.resolve(true);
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
      errorCode: null,
      pendingPermission: null,
      permissionTimedOut: false,
      ended: false,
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
      errorCode: null,
      pendingPermission: null,
      permissionTimedOut: false,
      ended: false,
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
      errorCode: "send_failed",
      pendingPermission: null,
      permissionTimedOut: false,
      ended: false,
    });
  });

  it("flags a full queue so the page can say so", async () => {
    const adapter = new FakeAdapter();
    adapter.promptError = new H5RequestError("queue_full", "prompt 429");
    const store = createH5ChatStore(adapter, "inst-1");

    await store.send("hello");

    expect(store.getState().errorCode).toBe("queue_full");
    expect(store.getState().error).toBe("queue_full");
    expect(store.getState().sending).toBe(false);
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

  it("queues a permission request and sends the chosen decision", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");
    const request = { toolCallId: "call-1", ruleName: "rm -rf", command: "rm -rf build" };

    store.requestPermission(request);
    expect(store.getState().pendingPermission).toEqual(request);

    await store.resolvePermission("allowed_once");

    expect(adapter.permissions).toEqual([
      { instanceId: "inst-1", toolCallId: "call-1", decision: "allowed_once" },
    ]);
    expect(store.getState().pendingPermission).toBeNull();
    expect(store.getState().permissionTimedOut).toBe(false);
  });

  it("sends a deny decision for the queued request", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    store.requestPermission({ toolCallId: "call-2", ruleName: "rm -rf", command: "rm -rf /" });
    await store.resolvePermission("rejected");

    expect(adapter.permissions).toEqual([
      { instanceId: "inst-1", toolCallId: "call-2", decision: "rejected" },
    ]);
    expect(store.getState().pendingPermission).toBeNull();
  });

  it("drops the card after 60 seconds and flags the timeout", async () => {
    vi.useFakeTimers();
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    store.requestPermission({ toolCallId: "call-1", ruleName: "rm -rf", command: "rm -rf build" });
    await vi.advanceTimersByTimeAsync(H5_PERMISSION_GATE_TIMEOUT_MS);

    expect(H5_PERMISSION_GATE_TIMEOUT_MS).toBe(60_000);
    expect(store.getState().pendingPermission).toBeNull();
    expect(store.getState().permissionTimedOut).toBe(true);
    expect(adapter.permissions).toEqual([]);
    vi.useRealTimers();
  });

  it("clears the timeout notice when a fresh request arrives", async () => {
    vi.useFakeTimers();
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    store.requestPermission({ toolCallId: "call-1", ruleName: "rm -rf", command: "rm -rf build" });
    await vi.advanceTimersByTimeAsync(H5_PERMISSION_GATE_TIMEOUT_MS);
    store.requestPermission({ toolCallId: "call-2", ruleName: "rm -rf", command: "rm -rf dist" });

    expect(store.getState().permissionTimedOut).toBe(false);
    expect(store.getState().pendingPermission?.toolCallId).toBe("call-2");
    vi.useRealTimers();
  });
});

describe("h5 chat store resume and queue", () => {
  it("restores the running turn and the queue depth after a refresh", async () => {
    const adapter = new FakeAdapter();
    adapter.nextStatus = {
      running: true,
      phase: "streaming",
      queuedFollowUps: 2,
      sessionId: "s1",
    };
    const store = createH5ChatStore(adapter, "inst-1");

    const status = await store.resume();

    expect(status?.sessionId).toBe("s1");
    expect(adapter.statusCalls).toEqual(["inst-1"]);
    expect(store.getState().phase).toBe("streaming");
    expect(store.getState().queuedFollowUps).toBe(2);
  });

  it("stays idle when the refresh status cannot be read", async () => {
    const adapter = new FakeAdapter();
    adapter.status = () => Promise.reject(new Error("offline"));
    const store = createH5ChatStore(adapter, "inst-1");

    expect(await store.resume()).toBeNull();
    expect(store.getState().phase).toBe("idle");
  });

  it("takes the queue depth from the server queue event", () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");

    store.applyQueueUpdate([], ["a", "b"]);
    expect(store.getState().queuedFollowUps).toBe(2);

    store.applyQueueUpdate([], []);
    expect(store.getState().queuedFollowUps).toBe(0);
  });

  it("marks the conversation ended and ignores later sends", async () => {
    const adapter = new FakeAdapter();
    const store = createH5ChatStore(adapter, "inst-1");
    store.applyStatus({ running: true, phase: "streaming", queuedFollowUps: 1, sessionId: "s1" });

    store.markEnded();
    await store.send("hello");

    expect(store.getState().ended).toBe(true);
    expect(store.getState().phase).toBe("idle");
    expect(store.getState().queuedFollowUps).toBe(0);
    expect(adapter.prompts).toEqual([]);
  });
});
