import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/open/status/route";
import { generateOpenApiToken } from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "open-api-status-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("GET /api/open/status", () => {
  it("returns the cwd resolved from the bearer token", async () => {
    const token = generateOpenApiToken("/home/me/project");
    const req = new NextRequest("http://localhost:30143/api/open/status", {
      headers: { authorization: `Bearer ${token}` },
    });

    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ cwd: "/home/me/project" });
  });

  it("401s without a valid token", async () => {
    const req = new NextRequest("http://localhost:30143/api/open/status");

    expect((await GET(req)).status).toBe(401);
  });
});
