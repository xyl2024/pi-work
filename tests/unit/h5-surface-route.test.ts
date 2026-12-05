import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GET } from "@/app/api/h5/[slug]/surface/route";
import { enableH5Entry, saveH5Config } from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-surface-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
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

describe("h5 surface route", () => {
  it("hands the page the surface its channel was configured with", async () => {
    const cwd = "/work/demo";
    const slug = slugFor(cwd);
    saveH5Config(cwd, {
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      allowedModels: [{ provider: "anthropic", modelId: "claude" }],
      thinkingLevel: "low",
      toolNames: ["read"],
    });

    const res = await GET(new Request(`http://localhost:30143/api/h5/${slug}/surface`), {
      params: Promise.resolve({ slug }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      regions: ["sidebar", "conversation", "mainView", "rightPanel", "statusBar", "edgeRail"],
      sidebar: {
        sessionScope: "cwd",
        sources: ["web", "h5"],
        canCreateSession: true,
        canRenameSession: true,
        canDeleteSession: false,
      },
      panelKinds: ["file", "gitDiff"],
      statusBarItems: ["machine", "git", "usage"],
      actions: {
        attachFiles: false,
        voiceInput: false,
        slashMenu: false,
        terminal: false,
        settings: false,
        dragDrop: false,
      },
      session: {
        sandboxPolicy: { mode: "workspace-write", approval: "ask" },
        allowedModels: [{ provider: "anthropic", modelId: "claude" }],
        thinkingLevel: "low",
      },
    });
  });

  it("keeps the surface stable for the defaults a bare channel carries", async () => {
    const slug = slugFor("/work/demo");

    const res = await GET(new Request(`http://localhost:30143/api/h5/${slug}/surface`), {
      params: Promise.resolve({ slug }),
    });

    const body = await res.json();
    expect(body.session.sandboxPolicy).toEqual({ mode: "workspace-write", approval: "ask" });
    expect(body.session.allowedModels).toBeNull();
    expect(body.session.thinkingLevel).toBeNull();
  });

  it("404s for a slug whose channel is not open", async () => {
    const res = await GET(new Request("http://localhost:30143/api/h5/nope/surface"), {
      params: Promise.resolve({ slug: "nope" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
