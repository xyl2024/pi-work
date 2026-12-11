import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createSandbox, type Sandbox } from "./sandbox";
import { listSessionsFromIndex } from "@/lib/server/sessions/index-store";
import { readSessionHeader, scanSessionHeader } from "@/lib/server/sessions/header";
import { GET } from "@/app/api/sessions/route";
import { GET as getWorkspaces } from "@/app/api/workspaces/route";
import type { SessionSourceKind } from "@/lib/shared/session-source-marker";

const SESSION_DIR = "--tmp-pi-work-session-source--";
const CWD = "/tmp/pi-work-session-source";
const OTHER_CWD = "/tmp/pi-work-session-source-other";

interface FixtureOptions {
  source?: SessionSourceKind;
  cwd?: string;
  assistant?: boolean;
}

let sandbox: Sandbox;

function writeSession(id: string, options: FixtureOptions = {}): string {
  const cwd = options.cwd ?? CWD;
  const markerLines = [
    ...(options.source
      ? [
          {
            type: "custom",
            id: `${id}-source`,
            parentId: null,
            timestamp: "2026-03-02T00:00:00.100Z",
            customType: "pi_work_session_source",
            data: { version: 1, source: options.source },
          },
        ]
      : []),
    ...(options.assistant
      ? [
          {
            type: "custom",
            id: `${id}-assistant`,
            parentId: options.source ? `${id}-source` : null,
            timestamp: "2026-03-02T00:00:00.200Z",
            customType: "pi_work_assistant_session",
            data: { version: 1 },
          },
        ]
      : []),
  ];
  const parentId = markerLines.length > 0 ? markerLines[markerLines.length - 1].id : null;
  const lines = [
    {
      type: "session",
      version: 3,
      id,
      timestamp: "2026-03-02T00:00:00.000Z",
      cwd,
    },
    ...markerLines,
    {
      type: "message",
      id: `${id}-user`,
      parentId,
      timestamp: "2026-03-02T00:00:01.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: `hello ${id}` }],
        timestamp: Date.parse("2026-03-02T00:00:01.000Z"),
      },
    },
  ];
  const dir = join(sandbox.agentDir, "sessions", SESSION_DIR);
  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, `${id}.jsonl`);
  writeFileSync(filePath, lines.map((line) => JSON.stringify(line)).join("\n") + "\n", "utf8");
  return filePath;
}

async function listSessions(query: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await GET(new Request(`http://localhost/api/sessions?${query}`));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function idsOf(body: Record<string, unknown>): string[] {
  return ((body.sessions as Array<{ id: string }>) ?? []).map((session) => session.id).sort();
}

beforeEach(() => {
  sandbox = createSandbox("pi-work-session-source-");
});

describe("session source marker on disk", () => {
  it("reads the source back from the session header", async () => {
    const h5Path = writeSession("h5-session", { source: "h5" });
    const webPath = writeSession("web-session", { source: "web" });
    const scheduledPath = writeSession("scheduled-session", { source: "scheduled" });
    const subagentPath = writeSession("subagent-session", { source: "subagent" });
    const legacyPath = writeSession("legacy-session");

    expect(readSessionHeader(h5Path)?.source).toBe("h5");
    expect((await scanSessionHeader(webPath))?.source).toBe("web");
    expect((await scanSessionHeader(scheduledPath))?.source).toBe("scheduled");
    expect((await scanSessionHeader(subagentPath))?.source).toBe("subagent");
    expect((await scanSessionHeader(legacyPath))?.source).toBeUndefined();
  });

  it("lands the source on the indexed session", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("web-session", { source: "web" });
    writeSession("scheduled-session", { source: "scheduled" });
    writeSession("subagent-session", { source: "subagent" });
    writeSession("legacy-session");

    const byId = new Map((await listSessionsFromIndex()).map((info) => [info.id, info]));

    expect(byId.get("h5-session")?.source).toBe("h5");
    expect(byId.get("web-session")?.source).toBe("web");
    expect(byId.get("scheduled-session")?.source).toBe("scheduled");
    expect(byId.get("subagent-session")?.source).toBe("subagent");
    expect(byId.get("legacy-session")?.source).toBeUndefined();
  });
});

describe("session list source filter", () => {
  it("returns every user visible session when no source is asked for", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("web-session", { source: "web" });
    writeSession("legacy-session");
    writeSession("assistant-session", { source: "h5", assistant: true });
    writeSession("scheduled-session", { source: "scheduled" });
    writeSession("subagent-session", { source: "subagent" });

    const { status, body } = await listSessions(`cwd=${encodeURIComponent(CWD)}&limit=50`);

    expect(status).toBe(200);
    expect(idsOf(body)).toEqual([
      "h5-session",
      "legacy-session",
      "scheduled-session",
      "subagent-session",
      "web-session",
    ]);
  });

  it("keeps only the requested sources, counting a missing marker as web", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("web-session", { source: "web" });
    writeSession("legacy-session");
    writeSession("other-cwd-h5", { source: "h5", cwd: OTHER_CWD });
    writeSession("scheduled-session", { source: "scheduled" });
    writeSession("subagent-session", { source: "subagent" });

    const h5Only = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=h5&limit=50`);
    expect(h5Only.status).toBe(200);
    expect(idsOf(h5Only.body)).toEqual(["h5-session"]);

    const webOnly = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=web&limit=50`);
    expect(idsOf(webOnly.body)).toEqual(["legacy-session", "web-session"]);

    const both = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=web,h5&limit=50`);
    expect(idsOf(both.body)).toEqual(["h5-session", "legacy-session", "web-session"]);

    const bothCwds = await listSessions(`sources=h5&limit=50`);
    expect(idsOf(bothCwds.body)).toEqual(["h5-session", "other-cwd-h5"]);
  });

  it("reports the source on each listed session", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("web-session", { source: "web" });

    const { body } = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=web,h5&limit=50`);
    const rows = body.sessions as Array<{ id: string; source?: string }>;

    expect(rows.find((row) => row.id === "h5-session")?.source).toBe("h5");
    expect(rows.find((row) => row.id === "web-session")?.source).toBe("web");
  });

  it("keeps the background sources out of a web and h5 listing", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("web-session", { source: "web" });
    writeSession("legacy-session");
    writeSession("scheduled-session", { source: "scheduled" });
    writeSession("subagent-session", { source: "subagent" });

    const { body } = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=web,h5&limit=50`);

    expect(idsOf(body)).toEqual(["h5-session", "legacy-session", "web-session"]);
  });

  it("accepts all four source values and rejects anything else", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("scheduled-session", { source: "scheduled" });

    const all = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=web,h5,scheduled,subagent&limit=50`);
    expect(all.status).toBe(200);
    expect(idsOf(all.body)).toEqual(["h5-session", "scheduled-session"]);

    const scheduledOnly = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=scheduled`);
    expect(scheduledOnly.status).toBe(200);
    expect(idsOf(scheduledOnly.body)).toEqual(["scheduled-session"]);

    const unknown = await listSessions(`cwd=${encodeURIComponent(CWD)}&sources=telegram`);
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toBe("Invalid session sources");
  });
});

describe("workspace list source filter", () => {
  it("accepts the four sources and rejects anything else", async () => {
    writeSession("h5-session", { source: "h5" });
    writeSession("scheduled-session", { source: "scheduled", cwd: OTHER_CWD });

    const ok = await getWorkspaces(
      new Request(`http://localhost/api/workspaces?sources=web,h5,scheduled,subagent&limit=all`),
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { workspaces: Array<{ cwd: string }> };
    expect(body.workspaces.map((workspace) => workspace.cwd).sort()).toEqual([CWD, OTHER_CWD].sort());

    const filtered = await getWorkspaces(new Request(`http://localhost/api/workspaces?sources=web,h5&limit=all`));
    const filteredBody = (await filtered.json()) as { workspaces: Array<{ cwd: string }> };
    expect(filteredBody.workspaces.map((workspace) => workspace.cwd)).toEqual([CWD]);

    const bad = await getWorkspaces(new Request(`http://localhost/api/workspaces?sources=cli`));
    expect(bad.status).toBe(400);
  });
});
