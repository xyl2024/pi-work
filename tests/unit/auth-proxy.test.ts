import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import authProxy from "@/proxy";
import { AUTH_COOKIE_NAME, createSessionToken } from "@/lib/server/auth";

const TRACKED_ENV = ["PI_WORK_AUTH_DISABLED", "PI_WORK_AUTH_USERNAME", "PI_WORK_AUTH_PASSWORD"];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const name of TRACKED_ENV) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(() => {
  for (const name of TRACKED_ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost:30143${path}`, {
    headers: cookie ? { cookie: `${AUTH_COOKIE_NAME}=${cookie}` } : undefined,
  });
}

function redirectTarget(res: Response): string | null {
  const location = res.headers.get("location");
  return location ? new URL(location).pathname : null;
}

describe("server track (unchanged behaviour)", () => {
  it("401s an API call without a credential", () => {
    const res = authProxy(request("/api/sessions"));

    expect(res.status).toBe(401);
  });

  it("lets an API call through with a valid credential", () => {
    const res = authProxy(request("/api/sessions", createSessionToken()));

    expect(res.status).toBe(200);
    expect(redirectTarget(res)).toBeNull();
  });

  it("401s an API call with a stale credential", () => {
    const token = createSessionToken();
    process.env.PI_WORK_AUTH_PASSWORD = "changed";

    expect(authProxy(request("/api/sessions", token)).status).toBe(401);
  });

  it("redirects an unauthenticated page visit to the login page", () => {
    const res = authProxy(request("/"));

    expect(res.status).toBe(307);
    expect(redirectTarget(res)).toBe("/login");
  });

  it("serves the login page to an unauthenticated visitor", () => {
    const res = authProxy(request("/login"));

    expect(res.status).toBe(200);
    expect(redirectTarget(res)).toBeNull();
  });

  it("bounces an authenticated visitor away from the login page", () => {
    const res = authProxy(request("/login", createSessionToken()));

    expect(redirectTarget(res)).toBe("/");
  });
});

describe("explicit unauthenticated deployment", () => {
  beforeEach(() => {
    process.env.PI_WORK_AUTH_DISABLED = "true";
  });

  it.each(["/", "/api", "/api/sessions", "/api/terminal"])("allows %s without a cookie", (path) => {
    const res = authProxy(request(path));
    expect(res.status).toBe(200);
    expect(redirectTarget(res)).toBeNull();
  });

  it("ignores stale cookies and redirects the login page to the app", () => {
    expect(authProxy(request("/api/sessions", "stale")).status).toBe(200);
    expect(redirectTarget(authProxy(request("/login")))).toBe("/");
  });

  it("restores authentication when the switch is turned off", () => {
    process.env.PI_WORK_AUTH_DISABLED = "false";
    expect(authProxy(request("/api/sessions")).status).toBe(401);
    expect(redirectTarget(authProxy(request("/")))).toBe("/login");
  });
});
