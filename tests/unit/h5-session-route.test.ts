import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionMocks = vi.hoisted(() => ({
  readSessionDetails: vi.fn(),
}));

vi.mock("@/lib/server/sessions", () => ({
  readSessionDetails: sessionMocks.readSessionDetails,
}));

import { GET } from "@/app/api/h5/[slug]/session/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";
import { writeH5SessionMapping } from "@/lib/server/open-management/h5-sessions";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-session-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  sessionMocks.readSessionDetails.mockReset();
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function slugFor(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function request(path: string): Request {
  return new Request(`http://localhost:30143${path}`);
}

describe("h5 history route", () => {
  it("hands back the history of the instance's own session", async () => {
    const slug = slugFor("/work/demo");
    writeH5SessionMapping(slug, "i1", { sessionId: "s1", sessionFile: "/tmp/s1.jsonl" });
    sessionMocks.readSessionDetails.mockResolvedValue({
      context: {
        messages: [{ role: "user", content: "hello", timestamp: 1 }],
        entryIds: ["e1"],
      },
    });

    const res = await GET(request(`/api/h5/${slug}/session?instance=i1`), {
      params: Promise.resolve({ slug }),
    });

    expect(await res.json()).toEqual({
      messages: [{ role: "user", content: "hello", timestamp: 1 }],
      entryIds: ["e1"],
      sessionId: "s1",
    });
    expect(sessionMocks.readSessionDetails).toHaveBeenCalledWith("s1");
  });

  it("returns empty history for a page instance that has not talked yet", async () => {
    const slug = slugFor("/work/demo");

    const res = await GET(request(`/api/h5/${slug}/session?instance=fresh`), {
      params: Promise.resolve({ slug }),
    });

    expect(await res.json()).toEqual({ messages: [], entryIds: [], sessionId: null });
    expect(sessionMocks.readSessionDetails).not.toHaveBeenCalled();
  });

  it("404s for a slug whose channel is not open", async () => {
    const res = await GET(request("/api/h5/nope/session?instance=i1"), {
      params: Promise.resolve({ slug: "nope" }),
    });

    expect(res.status).toBe(404);
  });
});
