import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;
let GET: (typeof import("@/app/api/subagents/route"))["GET"];
let POST: (typeof import("@/app/api/subagents/route"))["POST"];
let PUT: (typeof import("@/app/api/subagents/route"))["PUT"];
let DELETE: (typeof import("@/app/api/subagents/route"))["DELETE"];

function resetStoreGlobals(): void {
  delete (globalThis as { __piSubagentsDb?: unknown }).__piSubagentsDb;
  delete (globalThis as { __piSubagentProfilesSeeded?: unknown }).__piSubagentProfilesSeeded;
}

function jsonRequest(method: string, body?: unknown, search = ""): Request {
  return new Request(`http://localhost/api/subagents${search}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const validProfile = {
  name: "api_agent",
  description: "Created through the API.",
  systemPrompt: "Do the thing.",
  tools: ["read", "grep"],
  model: { provider: "anthropic", modelId: "claude" },
  thinkingLevel: "medium",
  sandboxPolicy: { mode: "full-access", approval: "never" },
  bot: { expression: 2, stateKey: "idle", shapeId: "blob", parts: [], accessories: [] },
  timeoutMs: 120_000,
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-subagents-api-"));
  process.env.PI_WORK_SUBAGENTS_DB = join(dir, "subagents.db");
  resetStoreGlobals();
  const route = await import("@/app/api/subagents/route");
  GET = route.GET;
  POST = route.POST;
  PUT = route.PUT;
  DELETE = route.DELETE;
});

afterAll(() => {
  resetStoreGlobals();
  delete process.env.PI_WORK_SUBAGENTS_DB;
  rmSync(dir, { recursive: true, force: true });
});

describe("/api/subagents handlers", () => {
  it("lists the seeded built-ins", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { profiles: Array<{ name: string; builtin: boolean }> };
    const names = body.profiles.map((profile) => profile.name);
    expect(names).toContain("codebase_explorer");
    expect(names).toContain("code_reviewer");
    expect(body.profiles.every((profile) => profile.builtin)).toBe(true);
  });

  it("creates, updates and deletes a profile", async () => {
    const created = await POST(jsonRequest("POST", validProfile));
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      profile: { name: string; builtin: boolean; sandboxPolicy: unknown };
    };
    expect(createdBody.profile.name).toBe("api_agent");
    expect(createdBody.profile.builtin).toBe(false);
    expect(createdBody.profile.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });

    expect((await POST(jsonRequest("POST", validProfile))).status).toBe(409);

    const updated = await PUT(
      jsonRequest("PUT", {
        ...validProfile,
        description: "Changed.",
        sandboxPolicy: { mode: "read-only", approval: "ask" },
      }),
    );
    expect(updated.status).toBe(200);
    const updatedBody = (await updated.json()) as { profile: { description: string; sandboxPolicy: unknown } };
    expect(updatedBody.profile.description).toBe("Changed.");
    expect(updatedBody.profile.sandboxPolicy).toEqual({ mode: "read-only", approval: "ask" });

    expect((await PUT(jsonRequest("PUT", { ...validProfile, name: "nope" }))).status).toBe(404);

    expect((await DELETE(jsonRequest("DELETE", undefined, "?name=api_agent"))).status).toBe(200);
    expect((await DELETE(jsonRequest("DELETE", undefined, "?name=api_agent"))).status).toBe(404);

    const after = await GET();
    const names = ((await after.json()) as { profiles: Array<{ name: string }> }).profiles.map(
      (profile) => profile.name,
    );
    expect(names).not.toContain("api_agent");
  });

  it("defaults a profile created without a sandbox policy to writing the project and asking", async () => {
    const withoutPolicy: Record<string, unknown> = { ...validProfile };
    delete withoutPolicy.sandboxPolicy;
    const created = await POST(jsonRequest("POST", { ...withoutPolicy, name: "default_mode" }));
    expect(created.status).toBe(201);
    expect(((await created.json()) as { profile: { sandboxPolicy: unknown } }).profile.sandboxPolicy).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
    expect((await DELETE(jsonRequest("DELETE", undefined, "?name=default_mode"))).status).toBe(200);
  });

  it("still reads the removed permission-mode field the old way", async () => {
    const legacy: Record<string, unknown> = { ...validProfile, name: "legacy_mode", permissionMode: "full_access" };
    delete legacy.sandboxPolicy;
    const created = await POST(jsonRequest("POST", legacy));
    expect(created.status).toBe(201);
    const body = (await created.json()) as { profile: { permissionMode?: unknown; sandboxPolicy: unknown } };
    expect(body.profile.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });
    expect(body.profile.permissionMode).toBeUndefined();
    expect((await DELETE(jsonRequest("DELETE", undefined, "?name=legacy_mode"))).status).toBe(200);
  });

  it("rejects invalid input with 400", async () => {
    expect((await POST(jsonRequest("POST", { ...validProfile, name: "Bad Name" }))).status).toBe(400);
    expect((await POST(jsonRequest("POST", { ...validProfile, systemPrompt: "" }))).status).toBe(400);
    expect((await POST(jsonRequest("POST", { ...validProfile, timeoutMs: 1 }))).status).toBe(400);
    expect((await POST(jsonRequest("POST", { ...validProfile, sandboxPolicy: { mode: "read-only" } }))).status).toBe(
      400,
    );
    expect((await POST(jsonRequest("POST", { ...validProfile, sandboxPolicy: "yolo" }))).status).toBe(400);
    expect(
      (await PUT(jsonRequest("PUT", { ...validProfile, sandboxPolicy: { mode: "read-only", approval: "auto" } })))
        .status,
    ).toBe(400);
    expect((await DELETE(jsonRequest("DELETE", undefined, "?name=Bad Name"))).status).toBe(400);
  });
});
