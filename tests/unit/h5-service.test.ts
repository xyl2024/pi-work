import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  handleH5Abort,
  handleH5Permission,
  handleH5Prompt,
  handleH5SetModel,
  handleH5Status,
  type H5PermissionDecision,
  type H5Session,
  type H5SessionPort,
  type H5StatusSnapshot,
} from "@/lib/server/open-management/h5-service";
import { H5_MAX_ACTIVE_INSTANCES, H5_QUEUE_LIMIT } from "@/lib/shared/h5-limits";
import {
  registerH5Instance,
  releaseH5Instance,
  activeH5InstanceCount,
} from "@/lib/server/open-management/h5-instances";
import { activeH5SessionCount } from "@/lib/server/open-management/h5-sessions";
import { disableH5Entry, enableH5Entry, saveH5Config } from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-service-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function channelFor(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

class FakeSession implements H5Session {
  sessionId = "session-1";
  actions: string[] = [];
  prompts: string[] = [];
  models: { provider: string; modelId: string }[] = [];
  permissionDecisions: { toolCallId: string; decision: H5PermissionDecision }[] = [];
  permissionResolved = true;
  queuedFollowUps = 0;
  private running = false;

  status(): H5StatusSnapshot {
    return {
      running: this.running,
      phase: this.running ? "streaming" : null,
      queuedFollowUps: this.queuedFollowUps,
    };
  }

  async dispatchPrompt(text: string): Promise<void> {
    this.actions.push("prompt");
    this.prompts.push(text);
    this.running = true;
  }

  async followUp(text: string): Promise<void> {
    this.actions.push("follow_up");
    this.prompts.push(text);
    this.queuedFollowUps += 1;
  }

  async abort(): Promise<void> {
    this.actions.push("abort");
    this.running = false;
    this.queuedFollowUps = 0;
  }

  async setModel(model: { provider: string; modelId: string }): Promise<void> {
    this.actions.push("set_model");
    this.models.push(model);
  }

  async resolvePermission(
    toolCallId: string,
    decision: H5PermissionDecision,
  ): Promise<boolean> {
    this.permissionDecisions.push({ toolCallId, decision });
    return this.permissionResolved;
  }

  waitTurnEnd(): Promise<boolean> {
    return Promise.resolve(!this.running);
  }

  endTurn(): void {
    this.running = false;
    this.queuedFollowUps = 0;
  }
}

class FakePort implements H5SessionPort {
  ensuredKeys: string[] = [];
  private readonly byKey = new Map<string, FakeSession>();

  private static keyOf(key: { slug: string; instanceId: string }): string {
    return `${key.slug}:${key.instanceId}`;
  }

  ensureSession(input: { key: { slug: string; instanceId: string } }): Promise<FakeSession> {
    const id = FakePort.keyOf(input.key);
    this.ensuredKeys.push(id);
    let session = this.byKey.get(id);
    if (!session) {
      session = new FakeSession();
      this.byKey.set(id, session);
    }
    return Promise.resolve(session);
  }

  findSession(key: { slug: string; instanceId: string }): Promise<FakeSession | null> {
    return Promise.resolve(this.byKey.get(FakePort.keyOf(key)) ?? null);
  }

  putSession(key: { slug: string; instanceId: string }, session: FakeSession): void {
    this.byKey.set(FakePort.keyOf(key), session);
  }

  sessionOf(key: { slug: string; instanceId: string }): FakeSession {
    const session = this.byKey.get(FakePort.keyOf(key));
    if (!session) throw new Error("no fake session");
    return session;
  }
}

function request(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Request {
  return new Request(`http://localhost:30143${path}`, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function prompt(
  port: H5SessionPort,
  slug: string,
  body: unknown,
): Promise<Response> {
  return await handleH5Prompt(request("POST", `/api/h5/${slug}/prompt`, body), slug, port);
}

describe("h5 authentication by slug", () => {
  it("rejects an unknown slug on every data action", async () => {
    const port = new FakePort();

    const prompted = await handleH5Prompt(
      request("POST", "/api/h5/nope/prompt", { prompt: "hi", instance: "i1" }),
      "nope",
      port,
    );
    const status = await handleH5Status(request("GET", "/api/h5/nope/status?instance=i1"), "nope", port);
    const abort = await handleH5Abort(request("POST", "/api/h5/nope/abort?instance=i1"), "nope", port);

    expect(prompted.status).toBe(404);
    expect(await prompted.json()).toEqual({ error: "not_found" });
    expect(status.status).toBe(404);
    expect(abort.status).toBe(404);
    expect(port.ensuredKeys).toEqual([]);
  });

  it("rejects a slug whose h5 channel is disabled", async () => {
    const slug = channelFor("/work/demo");
    disableH5Entry("/work/demo");

    const res = await handleH5Status(request("GET", `/api/h5/${slug}/status?instance=i1`), slug, new FakePort());

    expect(res.status).toBe(404);
  });
});

describe("h5 lazy session creation", () => {
  it("does not create a session when only status is asked for", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();

    const res = await handleH5Status(request("GET", `/api/h5/${slug}/status?instance=i1`), slug, port);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      running: false,
      phase: null,
      queuedFollowUps: 0,
      sessionId: null,
    });
    expect(port.ensuredKeys).toEqual([]);
  });

  it("creates the session on the first prompt and dispatches it", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();

    const res = await prompt(port, slug, { prompt: "hello", instance: "i1" });

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "prompt" });
    expect(port.ensuredKeys).toEqual([`${slug}:i1`]);
    expect(port.sessionOf({ slug, instanceId: "i1" }).prompts).toEqual(["hello"]);
  });

  it("keeps one session per page instance", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();

    await prompt(port, slug, { prompt: "one", instance: "i1" });
    port.sessionOf({ slug, instanceId: "i1" }).endTurn();
    await prompt(port, slug, { prompt: "two", instance: "i1" });
    await prompt(port, slug, { prompt: "other", instance: "i2" });

    expect(port.ensuredKeys).toEqual([`${slug}:i1`, `${slug}:i1`, `${slug}:i2`]);
    expect(port.sessionOf({ slug, instanceId: "i1" }).prompts).toEqual(["one", "two"]);
    expect(port.sessionOf({ slug, instanceId: "i2" }).prompts).toEqual(["other"]);
  });

  it("queues a prompt on a running session as a follow-up", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "first", instance: "i1" });

    const res = await prompt(port, slug, { prompt: "second", instance: "i1" });

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "follow_up" });
    expect(port.sessionOf({ slug, instanceId: "i1" }).actions).toEqual(["prompt", "follow_up"]);
  });
});

describe("h5 status and abort", () => {
  it("reports the live snapshot once the session exists", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5Status(request("GET", `/api/h5/${slug}/status?instance=i1`), slug, port);

    expect(await res.json()).toEqual({
      running: true,
      phase: "streaming",
      queuedFollowUps: 0,
      sessionId: "session-1",
    });
  });

  it("aborts the session behind the slug", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5Abort(request("POST", `/api/h5/${slug}/abort?instance=i1`), slug, port);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ aborted: true });
    expect(port.sessionOf({ slug, instanceId: "i1" }).actions).toEqual(["prompt", "abort"]);
  });

  it("answers abort for an unknown instance without inventing a session", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();

    const res = await handleH5Abort(request("POST", `/api/h5/${slug}/abort?instance=i9`), slug, port);

    expect(await res.json()).toEqual({ aborted: false });
    expect(port.ensuredKeys).toEqual([]);
  });
});

describe("h5 prompt validation", () => {
  it("rejects a body without a prompt", async () => {
    const slug = channelFor("/work/demo");
    const res = await prompt(new FakePort(), slug, { instance: "i1" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ invalid_request: "prompt" });
  });

  it("rejects a request without an instance id", async () => {
    const slug = channelFor("/work/demo");
    const res = await prompt(new FakePort(), slug, { prompt: "hi" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ invalid_request: "instance" });
  });
});

describe("h5 model switching", () => {
  it("switches the model of the running session inside the whitelist", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    saveH5Config(cwd, {
      allowedModels: [
        { provider: "anthropic", modelId: "claude" },
        { provider: "openai", modelId: "gpt-5" },
      ],
      toolNames: ["read"],
    });
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5SetModel(
      request("POST", `/api/h5/${slug}/model`, {
        instance: "i1",
        provider: "openai",
        modelId: "gpt-5",
      }),
      slug,
      port,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ model: { provider: "openai", modelId: "gpt-5" } });
    expect(port.sessionOf({ slug, instanceId: "i1" }).models).toEqual([
      { provider: "openai", modelId: "gpt-5" },
    ]);
  });

  it("rejects a model outside the whitelist without touching the session", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    saveH5Config(cwd, { allowedModels: [{ provider: "anthropic", modelId: "claude" }], toolNames: ["read"] });
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5SetModel(
      request("POST", `/api/h5/${slug}/model`, {
        instance: "i1",
        provider: "openai",
        modelId: "gpt-5",
      }),
      slug,
      port,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ invalid_request: "model" });
    expect(port.sessionOf({ slug, instanceId: "i1" }).models).toEqual([]);
  });

  it("accepts any model when no whitelist is configured", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5SetModel(
      request("POST", `/api/h5/${slug}/model`, {
        instance: "i1",
        provider: "openai",
        modelId: "gpt-5",
      }),
      slug,
      port,
    );

    expect(res.status).toBe(200);
  });

  it("404s when the instance has no session yet", async () => {
    const slug = channelFor("/work/demo");

    const res = await handleH5SetModel(
      request("POST", `/api/h5/${slug}/model`, {
        instance: "i9",
        provider: "openai",
        modelId: "gpt-5",
      }),
      slug,
      new FakePort(),
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "no_session" });
  });

  it("rejects an unknown slug and a missing model", async () => {
    const slug = channelFor("/work/demo");
    const unknown = await handleH5SetModel(
      request("POST", "/api/h5/nope/model", {
        instance: "i1",
        provider: "openai",
        modelId: "gpt-5",
      }),
      "nope",
      new FakePort(),
    );
    const missing = await handleH5SetModel(
      request("POST", `/api/h5/${slug}/model`, { instance: "i1" }),
      slug,
      new FakePort(),
    );

    expect(unknown.status).toBe(404);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ invalid_request: "model" });
  });
});

describe("h5 follow-up queue", () => {
  it("queues up to three follow-ups and then refuses more", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "first", instance: "i1" });

    for (const text of ["second", "third", "fourth"]) {
      const res = await prompt(port, slug, { prompt: text, instance: "i1" });
      expect(res.status).toBe(202);
    }

    const overflow = await prompt(port, slug, { prompt: "fifth", instance: "i1" });

    expect(H5_QUEUE_LIMIT).toBe(3);
    expect(overflow.status).toBe(429);
    expect(await overflow.json()).toEqual({ error: "queue_full" });
    expect(port.sessionOf({ slug, instanceId: "i1" }).prompts).toEqual([
      "first",
      "second",
      "third",
      "fourth",
    ]);
  });

  it("accepts a fresh prompt once the queue drained", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "first", instance: "i1" });
    for (const text of ["a", "b", "c"]) await prompt(port, slug, { prompt: text, instance: "i1" });

    port.sessionOf({ slug, instanceId: "i1" }).endTurn();
    const res = await prompt(port, slug, { prompt: "next", instance: "i1" });

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "prompt" });
  });
});

describe("h5 concurrency slots", () => {
  it("turns the sixth page instance of one cwd away as busy", () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);

    for (let i = 0; i < H5_MAX_ACTIVE_INSTANCES; i += 1) {
      expect(registerH5Instance(slug, `i${i}`).ok).toBe(true);
    }
    expect(H5_MAX_ACTIVE_INSTANCES).toBe(5);

    const overflow = registerH5Instance(slug, "i6");

    expect(overflow.ok).toBe(false);
    expect(activeH5InstanceCount(slug)).toBe(5);
    expect(activeH5SessionCount(cwd)).toBe(5);
  });

  it("frees the slot when the page goes away", () => {
    const slug = channelFor("/work/demo");
    for (let i = 0; i < H5_MAX_ACTIVE_INSTANCES; i += 1) registerH5Instance(slug, `i${i}`);

    releaseH5Instance(slug, "i0");

    expect(registerH5Instance(slug, "i6").ok).toBe(true);
  });

  it("answers busy when a prompt arrives beyond the limit", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });
    for (let i = 2; i < H5_MAX_ACTIVE_INSTANCES + 1; i += 1) {
      await prompt(port, slug, { prompt: "hello", instance: `i${i}` });
    }

    const res = await prompt(port, slug, { prompt: "hello", instance: "late" });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "busy" });
    expect(port.ensuredKeys).not.toContain(`${slug}:late`);
  });
});

describe("h5 permission decisions", () => {
  it("forwards an allow-once decision to the waiting gate", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5Permission(
      request("POST", `/api/h5/${slug}/permission`, {
        instance: "i1",
        toolCallId: "call-1",
        decision: "allowed_once",
      }),
      slug,
      port,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resolved: true });
    expect(port.sessionOf({ slug, instanceId: "i1" }).permissionDecisions).toEqual([
      { toolCallId: "call-1", decision: "allowed_once" },
    ]);
  });

  it("forwards a rejection", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    const res = await handleH5Permission(
      request("POST", `/api/h5/${slug}/permission`, {
        instance: "i1",
        toolCallId: "call-2",
        decision: "rejected",
      }),
      slug,
      port,
    );

    expect(await res.json()).toEqual({ resolved: true });
    expect(port.sessionOf({ slug, instanceId: "i1" }).permissionDecisions).toEqual([
      { toolCallId: "call-2", decision: "rejected" },
    ]);
  });

  it("refuses any decision outside the closed set without touching the session", async () => {
    const slug = channelFor("/work/demo");
    const port = new FakePort();
    await prompt(port, slug, { prompt: "hello", instance: "i1" });

    for (const decision of ["allow_similar", "allow_once", "deny", "cancelled", ""]) {
      const res = await handleH5Permission(
        request("POST", `/api/h5/${slug}/permission`, {
          instance: "i1",
          toolCallId: "call-1",
          decision,
        }),
        slug,
        port,
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ invalid_request: "decision" });
    }
    expect(port.sessionOf({ slug, instanceId: "i1" }).permissionDecisions).toEqual([]);
  });

  it("rejects an unknown slug", async () => {
    const res = await handleH5Permission(
      request("POST", "/api/h5/nope/permission", {
        instance: "i1",
        toolCallId: "call-1",
        decision: "rejected",
      }),
      "nope",
      new FakePort(),
    );

    expect(res.status).toBe(404);
  });
});
