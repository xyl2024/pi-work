import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readWorkspaceCatalog: vi.fn(),
}));

vi.mock("@/lib/server/execution-catalog", () => ({
  readWorkspaceCatalog: mocks.readWorkspaceCatalog,
}));

import { GET } from "@/app/api/channels/workspace-options/route";

type WorkspaceOptionsRoute = typeof import("@/app/api/channels/workspace-options/route");

beforeEach(() => {
  vi.clearAllMocks();
});

function get(): Promise<Response> {
  return (GET as WorkspaceOptionsRoute["GET"])();
}

describe("GET /api/channels/workspace-options", () => {
  it("lists the roots a channel may point at", async () => {
    mocks.readWorkspaceCatalog.mockResolvedValue({
      serverCwd: "/srv",
      roots: [
        { path: "/work/a", defaultTools: "all", isServerCwd: false },
        { path: "/work/b", defaultTools: "all", isServerCwd: false },
      ],
    });

    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ roots: ["/work/a", "/work/b"] });
  });

  it("answers with an empty list when no root is configured", async () => {
    mocks.readWorkspaceCatalog.mockResolvedValue({ serverCwd: "/srv", roots: [] });

    expect(await (await get()).json()).toEqual({ roots: [] });
  });
});

describe("channel workspace choices", () => {
  it("puts the current directory first, then the allowed roots, then recent ones", async () => {
    const { mergeChannelWorkspaceChoices } = await import("@/lib/shared/channels-workspace-options");

    expect(
      mergeChannelWorkspaceChoices({
        current: "/work/current",
        allowedRoots: ["/work/a", "/work/b"],
        recentCwds: ["/work/b", "/work/c"],
      }),
    ).toEqual(["/work/current", "/work/a", "/work/b", "/work/c"]);
  });

  it("leaves out an unset current directory", async () => {
    const { mergeChannelWorkspaceChoices } = await import("@/lib/shared/channels-workspace-options");

    expect(
      mergeChannelWorkspaceChoices({ current: null, allowedRoots: ["/work/a"], recentCwds: ["/work/a", "/work/c"] }),
    ).toEqual(["/work/a", "/work/c"]);
  });
});
