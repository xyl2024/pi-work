import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/open-api-credential/route";
import {
  readOpenApiEntry,
  resolveBearerCwd,
} from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "open-api-credential-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

const CWD = "/home/me/project";

function getReq(cwd: string | null): NextRequest {
  const url = cwd
    ? `http://localhost:30143/api/open-api-credential?cwd=${encodeURIComponent(cwd)}`
    : "http://localhost:30143/api/open-api-credential";
  return new NextRequest(url);
}

function postReq(cwd: string, action: string): NextRequest {
  return new NextRequest("http://localhost:30143/api/open-api-credential", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cwd, action }),
  });
}

describe("GET /api/open-api-credential", () => {
  it("400s without a cwd", async () => {
    expect((await GET(getReq(null))).status).toBe(400);
  });

  it("reports disabled with no token for an unknown cwd", async () => {
    const res = await GET(getReq(CWD));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: false, token: null });
  });

  it("reports the enabled entry with its token", async () => {
    await POST(postReq(CWD, "enable"));
    const entry = readOpenApiEntry(CWD);
    expect(entry?.enabled).toBe(true);

    const res = await GET(getReq(CWD));
    expect(await res.json()).toEqual({
      enabled: true,
      token: entry?.token,
    });
  });
});

describe("POST /api/open-api-credential", () => {
  it("enable generates a token that resolves to the cwd", async () => {
    const res = await POST(postReq(CWD, "enable"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enabled: boolean; token: string };
    expect(body.enabled).toBe(true);
    expect(body.token).toMatch(/^owk_/);
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${body.token}` },
      }),
    )).toBe(CWD);
  });

  it("re-enabling a disabled entry keeps its token", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    await POST(postReq(CWD, "disable"));
    const again = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    expect(again.token).toBe(first.token);
    expect(again.enabled).toBe(true);
  });

  it("reset issues a new token and retires the old one", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    const second = (await (await POST(postReq(CWD, "reset"))).json()) as { enabled: boolean; token: string };
    expect(second.token).not.toBe(first.token);
    expect(second.enabled).toBe(true);
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${first.token}` },
      }),
    )).toBeNull();
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${second.token}` },
      }),
    )).toBe(CWD);
  });

  it("disable keeps the entry but stops it resolving", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    const res = await POST(postReq(CWD, "disable"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enabled: boolean; token: string | null };
    expect(body.enabled).toBe(false);
    expect(body.token).toBeNull();
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${first.token}` },
      }),
    )).toBeNull();
    expect(readOpenApiEntry(CWD)?.token).toBe(first.token);
  });

  it("400s on an unknown action", async () => {
    expect((await POST(postReq(CWD, "explode"))).status).toBe(400);
  });

  it("400s on a malformed body", async () => {
    const req = new NextRequest("http://localhost:30143/api/open-api-credential", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json",
    });
    expect((await POST(req)).status).toBe(400);
  });
});
