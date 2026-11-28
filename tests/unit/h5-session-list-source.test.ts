import { describe, expect, it, vi } from "vitest";
import { createH5SessionListSource, type H5SessionRow } from "@/lib/client/h5-session-list-source";

function row(overrides: Partial<H5SessionRow> & { id: string }): H5SessionRow {
  return {
    cwd: "/work/demo",
    name: null,
    created: "2026-03-01T00:00:00.000Z",
    modified: "2026-03-01T00:00:00.000Z",
    messageCount: 2,
    firstMessage: "hello",
    source: "web",
    running: false,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function fakeFetch(body: unknown, status = 200) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string) => {
    calls.push(url);
    return jsonResponse(body, status);
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

function paramsOf(url: string): URLSearchParams {
  return new URL(url, "http://localhost").searchParams;
}

describe("h5 session list source", () => {
  it("asks the channel for the sidebar's sources, page size and cursor", async () => {
    const { fetchImpl, calls } = fakeFetch({ sessions: [], nextCursor: null });
    const source = createH5SessionListSource("abc", "/work/demo", fetchImpl);

    await source.listSessions({ cwd: "/work/demo", sources: ["h5"], limit: 20, cursor: "c2" });

    expect(calls[0].startsWith("/api/h5/abc/sessions?")).toBe(true);
    expect(paramsOf(calls[0]).get("sources")).toBe("h5");
    expect(paramsOf(calls[0]).get("limit")).toBe("20");
    expect(paramsOf(calls[0]).get("cursor")).toBe("c2");
  });

  it("keeps the sessions of the channel cwd and hands the cursor back", async () => {
    const { fetchImpl } = fakeFetch({
      sessions: [
        row({ id: "mine", cwd: "/work/demo", name: "Morning" }),
        row({ id: "elsewhere", cwd: "/work/other" }),
      ],
      nextCursor: "c2",
    });
    const source = createH5SessionListSource("abc", "/work/demo", fetchImpl);

    const page = await source.listSessions({ limit: 20 });

    expect(page.sessions.map((session) => session.id)).toEqual(["mine"]);
    expect(page.sessions[0]).toMatchObject({ cwd: "/work/demo", name: "Morning", messageCount: 2 });
    expect(page.nextCursor).toBe("c2");
  });

  it("loads the whole channel list for the workspace summary, sources included", async () => {
    const { fetchImpl, calls } = fakeFetch({
      sessions: [
        row({ id: "newer", modified: "2026-03-02T00:00:00.000Z", source: "h5", running: true }),
        row({ id: "older", modified: "2026-03-01T00:00:00.000Z" }),
      ],
    });
    const source = createH5SessionListSource("abc", "/work/demo", fetchImpl);

    const response = await source.listWorkspaces({ sources: ["web", "h5"], limit: 5 });

    expect(paramsOf(calls[0]).get("sources")).toBe("web,h5");
    expect(paramsOf(calls[0]).has("limit")).toBe(false);
    expect(response.workspaces).toEqual([
      {
        cwd: "/work/demo",
        lastUsed: "2026-03-02T00:00:00.000Z",
        totalSessions: 2,
        runningCount: 1,
        firstMessage: "hello",
      },
    ]);
  });

  it("reports an unavailable list as a failure", async () => {
    const { fetchImpl } = fakeFetch({ error: "boom" }, 500);
    const source = createH5SessionListSource("abc", "/work/demo", fetchImpl);

    await expect(source.listSessions({ limit: 20 })).rejects.toThrow("HTTP 500");
  });
});
