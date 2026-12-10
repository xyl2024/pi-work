import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ChannelsDb from "@/lib/server/channels/db";
import type * as ChannelsActivity from "@/lib/server/channels/activity";
import type { ChannelActivity, ChannelRecord } from "@/lib/shared/channels/types";
import { parseChannelConfigChange } from "@/lib/shared/channel-config-change";
import type * as ExecutionRoute from "@/app/api/channels/[channelId]/execution/route";

let dir: string;
let db: typeof ChannelsDb;
let activity: typeof ChannelsActivity;
let POST: typeof ExecutionRoute.POST;

function resetDb(): void {
  const handle = (globalThis as { __piChannelsDb?: { close: () => void } }).__piChannelsDb;
  handle?.close();
  delete (globalThis as { __piChannelsDb?: unknown }).__piChannelsDb;
}

function post(channelId: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost/api/channels/${channelId}/execution`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ channelId }) },
  );
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-channel-exec-route-"));
  process.env.PI_WORK_CHANNELS_DB = join(dir, "channels.db");
  globalThis.__piCreatedSpaceRoots = new Set([dir]);
  (await import("@/lib/server/file-access")).invalidateAllowedRootsCache();
  resetDb();
  db = await import("@/lib/server/channels/db");
  activity = await import("@/lib/server/channels/activity");
  POST = (await import("@/app/api/channels/[channelId]/execution/route")).POST;
});

afterEach(() => {
  resetDb();
  globalThis.__piCreatedSpaceRoots = undefined;
  void import("@/lib/server/file-access").then((mod) => mod.invalidateAllowedRootsCache());
  delete process.env.PI_WORK_CHANNELS_DB;
  rmSync(dir, { recursive: true, force: true });
});

describe("POST /api/channels/:id/execution", () => {
  it("writes the fields it was given and leaves the rest alone", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, {
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { channel: ChannelRecord };
    expect(body.channel).toMatchObject({
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
      modelProvider: null,
      modelId: null,
      thinkingLevel: null,
    });
    expect(db.getChannel(channel.id)).toMatchObject({
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
  });

  it("stores a model and a thinking level", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, {
      modelProvider: "anthropic",
      modelId: "claude-sonnet",
      thinkingLevel: "high",
    });

    expect(res.status).toBe(200);
    expect(db.getChannel(channel.id)).toMatchObject({
      modelProvider: "anthropic",
      modelId: "claude-sonnet",
      thinkingLevel: "high",
    });
  });

  it("clears a model back to following the default", async () => {
    const channel = db.createChannel("频道");
    db.updateChannel(channel.id, { modelProvider: "anthropic", modelId: "claude-sonnet" });

    const res = await post(channel.id, { modelProvider: null, modelId: null });

    expect(res.status).toBe(200);
    expect(db.getChannel(channel.id)).toMatchObject({ modelProvider: null, modelId: null });
  });

  it("rejects a sandbox tier channels do not offer", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, { sandboxPolicy: { mode: "read-only", approval: "ask" } });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_sandbox_policy" });
    expect(db.getChannel(channel.id)).toMatchObject({
      sandboxPolicy: { mode: "workspace-write", approval: "never" },
    });
  });

  it("rejects tool names that are not a selection", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, { toolNames: "bash" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_tool_names" });
  });

  it("rejects an unknown thinking level", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, { thinkingLevel: "ultra" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_thinking_level" });
  });

  it("rejects half a model", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, { modelProvider: "anthropic" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_model" });
  });

  it("rejects a working directory that does not exist", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, { workspaceId: join(dir, "missing") });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "workspace_not_found" });
    expect(db.getChannel(channel.id)?.workspaceId).toBeNull();
  });

  it("rejects a body that is not json", async () => {
    const channel = db.createChannel("频道");

    const res = await post(channel.id, "{oops");

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_json" });
  });

  it("reports a missing channel", async () => {
    const res = await post("nope", { thinkingLevel: "low" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("config change activity", () => {
  function changes(channelId: string): ChannelActivity[] {
    return activity.listActivity(channelId).filter((event) => event.kind === "config_changed");
  }

  function recordedChanges(channelId: string): unknown {
    return parseChannelConfigChange(changes(channelId)[0]?.detail ?? "");
  }

  it("records what changed without picking a language", async () => {
    const channel = db.createChannel("频道");

    await post(channel.id, { toolNames: ["bash", "read", "edit"] });

    expect(recordedChanges(channel.id)).toEqual([
      { field: "toolNames", before: "all", after: ["bash", "read", "edit"] },
    ]);
  });

  it("records the sandbox tiers as values", async () => {
    const channel = db.createChannel("频道");

    await post(channel.id, { sandboxPolicy: { mode: "full-access", approval: "never" } });

    expect(recordedChanges(channel.id)).toEqual([
      {
        field: "sandboxPolicy",
        before: { mode: "workspace-write", approval: "never" },
        after: { mode: "full-access", approval: "never" },
      },
    ]);
  });

  it("records the working directory and resets the session", async () => {
    const channel = db.createChannel("频道");
    db.updateChannel(channel.id, { currentSessionId: "session-1" });

    const res = await post(channel.id, { workspaceId: dir });

    expect(res.status).toBe(200);
    expect(db.getChannel(channel.id)?.currentSessionId).toBeNull();
    expect(recordedChanges(channel.id)).toEqual([{ field: "workspace", before: null, after: dir }]);
  });

  it("records nothing when the patch changes nothing", async () => {
    const channel = db.createChannel("频道");

    await post(channel.id, {
      toolNames: "all",
      sandboxPolicy: { mode: "workspace-write", approval: "never" },
    });

    expect(changes(channel.id)).toEqual([]);
  });

  it("records nothing for a rejected patch", async () => {
    const channel = db.createChannel("频道");

    await post(channel.id, { toolNames: "bash" });

    expect(changes(channel.id)).toEqual([]);
  });
});
