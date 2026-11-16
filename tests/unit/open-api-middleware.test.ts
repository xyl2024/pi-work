import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import authProxy from "@/proxy";
import { AUTH_COOKIE_NAME, createSessionToken } from "@/lib/server/auth";
import { enableOpenApiEntry } from "@/lib/server/open-api/credentials";

function tokenFor(cwd: string): string {
  return enableOpenApiEntry(cwd).token;
}

const TRACKED_ENV = [
  "PI_WORK_DATA_DIR",
  "PI_WORK_DESKTOP",
  "PI_WORK_DESKTOP_SECRET",
  "PI_WORK_AUTH_DISABLED",
  "PI_WORK_AUTH_USERNAME",
  "PI_WORK_AUTH_PASSWORD",
];
let saved: Record<string, string | undefined> = {};
let dataDir: string;

beforeEach(() => {
  saved = {};
  for (const name of TRACKED_ENV) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  dataDir = mkdtempSync(join(tmpdir(), "open-api-middleware-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  for (const name of TRACKED_ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  rmSync(dataDir, { recursive: true, force: true });
});

function request(path: string, headers?: Record<string, string>): NextRequest {
  return new NextRequest(`http://localhost:30143${path}`, { headers });
}

describe("open api branch", () => {
  it("lets a valid bearer token through to /api/open/*", () => {
    const token = tokenFor("/home/me/project");

    const res = authProxy(request("/api/open/status", { authorization: `Bearer ${token}` }));

    expect(res.status).toBe(200);
  });

  it("401s /api/open/* without a token", () => {
    expect(authProxy(request("/api/open/status")).status).toBe(401);
  });

  it("lets the OpenAPI doc through without a token", () => {
    expect(authProxy(request("/api/open/openapi.json")).status).toBe(200);
  });

  it("401s /api/open/* with an invalid token", () => {
    tokenFor("/home/me/project");

    expect(
      authProxy(request("/api/open/status", { authorization: "Bearer nope" })).status,
    ).toBe(401);
  });

  it("does not let a session cookie through to /api/open/*", () => {
    tokenFor("/home/me/project");

    const res = authProxy(request("/api/open/status", { cookie: `${AUTH_COOKIE_NAME}=${createSessionToken()}` }));

    expect(res.status).toBe(401);
  });

  it("does not let an open token through to other /api/* paths", () => {
    const token = tokenFor("/home/me/project");

    expect(authProxy(request("/api/sessions", { authorization: `Bearer ${token}` })).status).toBe(401);
  });

  it("still requires a token on /api/open/* when auth is disabled", () => {
    process.env.PI_WORK_AUTH_DISABLED = "true";

    expect(authProxy(request("/api/open/status")).status).toBe(401);
  });
});
