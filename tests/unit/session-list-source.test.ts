import { describe, expect, it, vi } from "vitest";
import {
  createHttpSessionListSource,
  sessionListParams,
  workspaceListParams,
} from "@/lib/client/session-list-source";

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

describe("session list query params", () => {
  it("asks for one cwd with paging and a date range", () => {
    const params = sessionListParams({
      cwd: "/work/demo",
      limit: 20,
      cursor: "c1",
      dateRange: { from: Date.parse("2026-03-02T00:00:00.000Z"), before: Date.parse("2026-03-03T00:00:00.000Z") },
    });

    expect(params.get("cwd")).toBe("/work/demo");
    expect(params.get("limit")).toBe("20");
    expect(params.get("cursor")).toBe("c1");
    expect(params.get("modifiedFrom")).toBe("2026-03-02T00:00:00.000Z");
    expect(params.get("modifiedBefore")).toBe("2026-03-03T00:00:00.000Z");
  });

  it("leaves cwd out when the caller wants every project", () => {
    const params = sessionListParams({ limit: 50 });

    expect(params.has("cwd")).toBe(false);
    expect(params.has("sources")).toBe(false);
    expect(params.has("modifiedFrom")).toBe(false);
    expect(params.get("limit")).toBe("50");
  });

  it("passes the source set as one comma separated value", () => {
    const params = sessionListParams({ limit: 20, sources: ["web", "h5"] });

    expect(params.get("sources")).toBe("web,h5");
    expect(sessionListParams({ limit: 20, sources: [] }).has("sources")).toBe(false);
  });

  it("scopes workspaces with the same cwd and sources, under the today date prefix", () => {
    const params = workspaceListParams({
      cwd: "/work/demo",
      sources: ["h5"],
      limit: 10,
      dateRange: { from: Date.parse("2026-03-02T00:00:00.000Z"), before: Date.parse("2026-03-03T00:00:00.000Z") },
    });

    expect(params.get("cwd")).toBe("/work/demo");
    expect(params.get("sources")).toBe("h5");
    expect(params.get("todayFrom")).toBe("2026-03-02T00:00:00.000Z");
    expect(params.has("modifiedFrom")).toBe(false);
  });
});

describe("http session list source", () => {
  it("lists one page of sessions for the requested cwd", async () => {
    const { fetchImpl, calls } = fakeFetch({ sessions: [{ id: "s1" }], nextCursor: "c2" });
    const source = createHttpSessionListSource(fetchImpl);

    const page = await source.listSessions({ cwd: "/work/demo", limit: 20, sources: ["web", "h5"] });

    expect(page).toEqual({ sessions: [{ id: "s1" }], nextCursor: "c2" });
    expect(calls[0].startsWith("/api/sessions?")).toBe(true);
    expect(paramsOf(calls[0]).get("cwd")).toBe("/work/demo");
    expect(paramsOf(calls[0]).get("sources")).toBe("web,h5");
  });

  it("reports an unavailable list as a failure", async () => {
    const { fetchImpl } = fakeFetch({ error: "boom" }, 500);
    const source = createHttpSessionListSource(fetchImpl);

    await expect(source.listSessions({ limit: 20 })).rejects.toThrow("HTTP 500");
  });

  it("lists workspaces through their own endpoint", async () => {
    const { fetchImpl, calls } = fakeFetch({ workspaces: [], nextCursor: null });
    const source = createHttpSessionListSource(fetchImpl);

    await source.listWorkspaces({ limit: 10 });

    expect(calls[0].startsWith("/api/workspaces?")).toBe(true);
  });
});
