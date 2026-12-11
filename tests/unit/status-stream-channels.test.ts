import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createStatusSources } from "@/lib/server/status-stream/sources";
import type { GlobalStatus } from "@/lib/shared/status-stream-types";
import type * as ActivityModule from "@/lib/server/channels/activity";
import type * as ChannelsDb from "@/lib/server/channels/db";
import type * as HealthModule from "@/lib/server/channels/health";
import type * as ManagerModule from "@/lib/server/channels/manager";

let dir: string;
let activity: typeof ActivityModule;
let channelsDb: typeof ChannelsDb;
let health: typeof HealthModule;
let manager: typeof ManagerModule;

function resetDb(): void {
  const handle = (globalThis as { __piChannelsDb?: { close: () => void } }).__piChannelsDb;
  handle?.close();
  delete (globalThis as { __piChannelsDb?: unknown }).__piChannelsDb;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "status-stream-channels-"));
  process.env.PI_WORK_CHANNELS_DB = join(dir, "channels.db");
  resetDb();
  activity = await import("@/lib/server/channels/activity");
  channelsDb = await import("@/lib/server/channels/db");
  health = await import("@/lib/server/channels/health");
  manager = await import("@/lib/server/channels/manager");
});

afterEach(() => {
  resetDb();
  delete process.env.PI_WORK_CHANNELS_DB;
  delete globalThis.__piCreatedSpaceRoots;
  rmSync(dir, { recursive: true, force: true });
  vi.useRealTimers();
});

async function globalSnapshot(): Promise<GlobalStatus> {
  return (await createStatusSources()("global").snapshot()) as GlobalStatus;
}

function connect(channelId: string): void {
  channelsDb.updateChannel(channelId, { status: "connected" });
}

function newChannel(name = "support"): string {
  return channelsDb.createChannel(name).id;
}

function fakeWorker(running: boolean) {
  return { start: vi.fn(), stop: vi.fn(), isRunning: () => running };
}

describe("global status channels", () => {
  it("counts the channels that are connected", async () => {
    const connected = newChannel("connected");
    connect(connected);
    newChannel("pending");

    expect((await globalSnapshot()).channels.connected).toBe(1);
  });

  it("carries each channel's worker, health, workspace and activity", async () => {
    const channelId = newChannel();
    connect(channelId);
    manager.registerWorker(channelId, fakeWorker(true));
    health.updateWorkerHealth(channelId, { lastPollAt: "2024-01-01T00:00:00.000Z", consecutiveFailures: 2 });
    activity.pushActivity(channelId, { kind: "message_received", text: "hi" });

    const live = (await globalSnapshot()).channels.live;

    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({
      id: channelId,
      monitorRunning: true,
      workspaceAvailable: null,
      health: { lastPollAt: "2024-01-01T00:00:00.000Z", consecutiveFailures: 2 },
    });
    expect(live[0].activity.map((entry) => entry.kind)).toEqual(["message_received"]);
  });

  it("reports a missing workspace and a missing worker as such", async () => {
    const channelId = newChannel();
    channelsDb.updateChannel(channelId, { workspaceId: join(dir, "gone") });

    const [live] = (await globalSnapshot()).channels.live;

    expect(live.workspaceAvailable).toBe(false);
    expect(live.monitorRunning).toBe(false);
    expect(live.health).toBeNull();
  });

  it("keeps the activity tail bounded no matter how many entries or channels pile up", async () => {
    const only = newChannel("only");
    for (let i = 0; i < 60; i += 1) activity.pushActivity(only, { kind: "reply", text: `m${i}` });
    expect((await globalSnapshot()).channels.live[0].activity).toHaveLength(50);

    for (let n = 0; n < 4; n += 1) {
      const channelId = newChannel(`extra-${n}`);
      for (let i = 0; i < 60; i += 1) activity.pushActivity(channelId, { kind: "reply", text: `m${i}` });
    }

    const live = (await globalSnapshot()).channels.live;
    const total = live.reduce((sum, channel) => sum + channel.activity.length, 0);

    expect(live).toHaveLength(5);
    expect(Math.max(...live.map((channel) => channel.activity.length))).toBe(40);
    expect(total).toBe(200);
  });

  it("signals the global topic on every channel write", async () => {
    const source = createStatusSources({ globalSignalWindowMs: 1 })("global");
    const onChange = vi.fn();
    const channelId = newChannel();
    const stop = source.subscribe(onChange);

    health.updateWorkerHealth(channelId, { lastPollAt: "2024-01-01T00:00:00.000Z" });
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    activity.pushActivity(channelId, { kind: "message_received" });
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));

    manager.registerWorker(channelId, fakeWorker(true));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(3));

    connect(channelId);
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(4));

    manager.startChannel(channelId);
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(5));

    manager.stopChannel(channelId);
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(6));

    channelsDb.deleteChannel(channelId);
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(7));

    stop();
  });

  it("re-reads the snapshot on a slow beat while someone is listening", () => {
    vi.useFakeTimers();
    const source = createStatusSources()("global");
    const onChange = vi.fn();

    const stop = source.subscribe(onChange);
    expect(onChange).not.toHaveBeenCalled();

    vi.advanceTimersByTime(30_000);
    expect(onChange).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(30_000);
    expect(onChange).toHaveBeenCalledTimes(2);

    stop();
    vi.advanceTimersByTime(90_000);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
