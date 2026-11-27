import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  dataPath,
} from "@/lib/server/data-dir";
import {
  disableH5Entry,
  disableOpenApiToken,
  disableOpenManagementGate,
  enableH5Entry,
  enableOpenApiEntry,
  enableOpenManagementGate,
  readOpenApiEntry,
  resetOpenApiToken,
  resolveBearerCwd,
  resolveH5ChannelBySlug,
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

function tokenFor(cwd: string): string {
  return enableOpenApiEntry(cwd).token;
}

function bearerRequest(token: string | undefined): Request {
  return new Request("http://localhost:30143/api/open/status", {
    headers: token === undefined ? undefined : { authorization: `Bearer ${token}` },
  });
}

describe("token store", () => {
  it("enabling a cwd issues a token that resolves to the bound cwd", () => {
    const token = tokenFor("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("re-enabling an already enabled cwd keeps its token", () => {
    const first = tokenFor("/home/me/project");
    const second = tokenFor("/home/me/project");

    expect(second).toBe(first);
  });

  it("resolves only through an Authorization Bearer header", () => {
    tokenFor("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(undefined))).toBeNull();
    expect(resolveBearerCwd(new Request("http://localhost/api/open/status?token=x"))).toBeNull();
  });

  it("reset invalidates the old token and issues a new one", () => {
    const old = tokenFor("/home/me/project");
    const fresh = resetOpenApiToken("/home/me/project");

    expect(fresh).not.toBe(old);
    expect(resolveBearerCwd(bearerRequest(old))).toBeNull();
    expect(resolveBearerCwd(bearerRequest(fresh))).toBe("/home/me/project");
  });

  it("a disabled cwd resolves no token until it is enabled again", () => {
    const token = tokenFor("/home/me/project");
    disableOpenApiToken("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(token))).toBeNull();

    enableOpenApiEntry("/home/me/project");
    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("the total gate closes the API token too", () => {
    const token = tokenFor("/home/me/project");
    disableOpenManagementGate("/home/me/project");

    expect(resolveBearerCwd(bearerRequest(token))).toBeNull();

    enableOpenManagementGate("/home/me/project");
    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("tokens survive a restart because they are persisted under the data dir", () => {
    const token = tokenFor("/home/me/project");
    const entry = readOpenApiEntry("/home/me/project");

    expect(entry).toMatchObject({
      token,
      enabled: true,
      api: { enabled: true },
      h5: { enabled: false, slug: null },
    });
    expect(resolveBearerCwd(bearerRequest(token))).toBe("/home/me/project");
  });

  it("an unknown token resolves to nothing", () => {
    tokenFor("/home/me/project");

    expect(resolveBearerCwd(bearerRequest("not-a-token"))).toBeNull();
  });

  it("persists the token store with owner-only permissions", () => {
    tokenFor("/home/me/project");

    expect(statSync(dataPath("open-api-tokens.json")).mode & 0o777).toBe(0o600);
  });
});

describe("h5 channel lookup", () => {
  it("resolves a slug while the gate and the H5 switch are open", () => {
    const slug = enableH5Entry("/home/me/project").h5.slug ?? "";

    expect(resolveH5ChannelBySlug(slug)?.cwd).toBe("/home/me/project");
  });

  it("fails when the H5 switch is off", () => {
    const slug = enableH5Entry("/home/me/project").h5.slug ?? "";
    disableH5Entry("/home/me/project");

    expect(resolveH5ChannelBySlug(slug)).toBeNull();
  });

  it("fails when the total gate is off", () => {
    const slug = enableH5Entry("/home/me/project").h5.slug ?? "";
    disableOpenManagementGate("/home/me/project");

    expect(resolveH5ChannelBySlug(slug)).toBeNull();
  });

  it("fails for an unknown slug", () => {
    expect(resolveH5ChannelBySlug("nope")).toBeNull();
    expect(resolveH5ChannelBySlug("")).toBeNull();
  });
});
