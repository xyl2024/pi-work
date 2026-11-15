import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  disableOpenApiToken,
  enableOpenApiToken,
  generateOpenApiToken,
  readOpenApiEntry,
  resetOpenApiToken,
  resolveBearerCwd,
} from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "open-api-credentials-"));
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function bearerRequest(token: string | undefined): Request {
  return new Request("http://localhost:30143/api/open/status", {
    headers: token === undefined ? undefined : { authorization: `Bearer ${token}` },
  });
}

describe("token store", () => {
  it("generates a token that resolves to the bound cwd", () => {
    const token = generateOpenApiToken("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("resolves only through an Authorization Bearer header", () => {
    generateOpenApiToken("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(undefined))).toBeNull();
    expect(resolveBearerCwd(new Request("http://localhost/api/open/status?token=x"))).toBeNull();
  });

  it("reset invalidates the old token and issues a new one", () => {
    const old = generateOpenApiToken("/home/me/project");
    const fresh = resetOpenApiToken("/home/me/project");

    expect(fresh).not.toBe(old);
    expect(resolveBearerCwd(bearerRequest(old))).toBeNull();
    expect(resolveBearerCwd(bearerRequest(fresh))).toBe("/home/me/project");
  });

  it("a disabled cwd resolves no token", () => {
    const token = generateOpenApiToken("/home/me/project");
    disableOpenApiToken("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(token))).toBeNull();

    enableOpenApiToken("/home/me/project");
    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("tokens survive a restart because they are persisted under the data dir", () => {
    const token = generateOpenApiToken("/home/me/project");
    const entry = readOpenApiEntry("/home/me/project");

    expect(entry).toEqual({ token, enabled: true });
    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("an unknown token resolves to nothing", () => {
    generateOpenApiToken("/home/me/project");

    expect(resolveBearerCwd(bearerRequest("not-a-token"))).toBeNull();
  });
});
