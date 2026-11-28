import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gitMocks = vi.hoisted(() => ({ getRepoStatus: vi.fn() }));
const auditMocks = vi.hoisted(() => ({ summarizeSessions: vi.fn() }));
const subagentMocks = vi.hoisted(() => ({ listDescendantSubagentSessionIds: vi.fn() }));
const shellMocks = vi.hoisted(() => ({ currentInteractiveShellName: vi.fn() }));

vi.mock("@/lib/server/git-diff", () => ({ getRepoStatus: gitMocks.getRepoStatus }));
vi.mock("@/lib/server/token-audit-store", () => ({ summarizeSessions: auditMocks.summarizeSessions }));
vi.mock("@/lib/server/subagent-store", () => ({
  listDescendantSubagentSessionIds: subagentMocks.listDescendantSubagentSessionIds,
}));
vi.mock("@/lib/server/interactive-shell", () => ({
  currentInteractiveShellName: shellMocks.currentInteractiveShellName,
}));

import { GET } from "@/app/api/h5/[slug]/status-bar/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";
import { writeH5SessionMapping } from "@/lib/server/open-management/h5-sessions";
import { EMPTY_GIT_SUMMARY } from "@/lib/shared/git-summary";

const USAGE = {
  inputTokensWithCache: 1200,
  inputTokens: 1000,
  outputTokens: 300,
  cacheReadTokens: 200,
  cacheWriteTokens: 0,
  totalTokens: 1500,
  costTotal: 0.0123,
  cacheHitRate: 0.5,
  avgTtftMs: 800,
  avgGenerationTps: 40,
  messageCount: 3,
};

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-status-bar-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  gitMocks.getRepoStatus.mockReset().mockResolvedValue({
    branch: "main",
    files: [
      { path: "a.ts", additions: 3, deletions: 1 },
      { path: "b.ts", additions: 2, deletions: 0 },
    ],
  });
  auditMocks.summarizeSessions.mockReset().mockReturnValue(USAGE);
  subagentMocks.listDescendantSubagentSessionIds.mockReset().mockReturnValue(["sub1"]);
  shellMocks.currentInteractiveShellName.mockReset().mockReturnValue("bash");
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function openChannel(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function request(slug: string, instance?: string): Promise<Response> {
  const query = instance ? `?instance=${encodeURIComponent(instance)}` : "";
  return GET(new Request(`http://localhost:30143/api/h5/${slug}/status-bar${query}`), {
    params: Promise.resolve({ slug }),
  });
}

describe("h5 status bar route", () => {
  it("reports the machine and the channel cwd repository", async () => {
    const cwd = "/work/demo";
    const slug = openChannel(cwd);

    const res = await request(slug);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      os: expect.any(String),
      shell: "bash",
      git: { branch: "main", changedFiles: 2, additions: 5, deletions: 1 },
      session: null,
    });
    expect(gitMocks.getRepoStatus).toHaveBeenCalledWith(cwd);
  });

  it("reports the usage of the session the instance is bound to, subagents included", async () => {
    const slug = openChannel("/work/demo");
    writeH5SessionMapping(slug, "inst-1", { sessionId: "sess-1", sessionFile: "/sessions/sess-1.jsonl" });

    const res = await request(slug, "inst-1");

    expect((await res.json()).session).toEqual(USAGE);
    expect(auditMocks.summarizeSessions).toHaveBeenCalledWith(["sess-1", "sub1"]);
  });

  it("carries no global numbers", async () => {
    const slug = openChannel("/work/demo");

    const body = await (await request(slug, "inst-1")).json();

    expect(Object.keys(body).sort()).toEqual(["git", "os", "session", "shell"]);
  });

  it("falls back to an empty git summary when the cwd is not a repository", async () => {
    const slug = openChannel("/work/demo");
    gitMocks.getRepoStatus.mockRejectedValue(new Error("not a repo"));

    const res = await request(slug);

    expect((await res.json()).git).toEqual(EMPTY_GIT_SUMMARY);
  });

  it("404s for a slug whose channel is not open", async () => {
    const res = await request("nope");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
