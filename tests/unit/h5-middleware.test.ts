import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import authProxy from "@/proxy";
import { AUTH_COOKIE_NAME, createSessionToken } from "@/lib/server/auth";
import { disableH5Entry, enableH5Entry } from "@/lib/server/open-api/credentials";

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
  dataDir = mkdtempSync(join(tmpdir(), "h5-middleware-"));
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

function slugFor(cwd: string): string {
  const entry = enableH5Entry(cwd);
  const slug = entry.h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function loginCookie(): string {
  return `${AUTH_COOKIE_NAME}=${createSessionToken()}`;
}

describe("h5 branch", () => {
  it("lets /h5/<slug> through without a session cookie", () => {
    const slug = slugFor("/work/demo");

    const res = authProxy(request(`/h5/${slug}`));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("renders the unavailable page for an unknown slug", () => {
    const res = authProxy(request("/h5/not-a-real-slug"));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toContain("/h5/unavailable");
  });

  it("renders the unavailable page once the h5 channel is disabled", () => {
    const slug = slugFor("/work/demo");
    disableH5Entry("/work/demo");

    const res = authProxy(request(`/h5/${slug}`));

    expect(res.headers.get("x-middleware-rewrite")).toContain("/h5/unavailable");
  });

  it("does not rewrite a logged-in visitor to a different identity", () => {
    const slug = slugFor("/work/demo");

    const res = authProxy(request(`/h5/${slug}`, { cookie: loginCookie() }));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    expect(res.headers.get("location")).toBeNull();
  });

  it("allows any site to frame the h5 page", () => {
    const slug = slugFor("/work/demo");

    const res = authProxy(request(`/h5/${slug}`));

    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors *");
  });

  it("keeps the unavailable page reachable without a session cookie", () => {
    const res = authProxy(request("/h5/unavailable"));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors *");
  });

  it("lets /api/h5/<slug>/* through without a session cookie", () => {
    const slug = slugFor("/work/demo");

    expect(authProxy(request(`/api/h5/${slug}/status`)).status).toBe(200);
    expect(authProxy(request(`/api/h5/${slug}/status`, { cookie: loginCookie() })).status).toBe(200);
  });

  it("answers 404 for data routes with an unknown slug", async () => {
    const res = authProxy(request("/api/h5/not-a-real-slug/status"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("does not let the h5 prefix leak other api routes", () => {
    expect(authProxy(request("/api/sessions")).status).toBe(401);
  });
});
