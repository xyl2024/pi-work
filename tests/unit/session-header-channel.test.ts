import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  SESSION_SOURCE_ENTRY_TYPE,
  buildSessionSourceMarkerData,
} from "@/lib/shared/session-source-marker";
import { readSessionHeader } from "@/lib/server/sessions/reader";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeSession(lines: unknown[]): string {
  const root = mkdtempSync(path.join(tmpdir(), "pi-work-channel-header-"));
  created.push(root);
  const dir = path.join(root, "sessions", "--tmp-project--");
  mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, "s.jsonl");
  writeFileSync(filePath, lines.map((line) => JSON.stringify(line)).join("\n") + "\n", "utf8");
  return filePath;
}

function header(): unknown {
  return {
    type: "session",
    version: 3,
    id: "s-1",
    timestamp: "2026-01-02T03:04:05.000Z",
    cwd: "/tmp/project",
  };
}

function sourceMarker(data: unknown): unknown {
  return {
    type: "custom",
    id: "c-1",
    parentId: "h-1",
    timestamp: "2026-01-02T03:04:06.000Z",
    customType: SESSION_SOURCE_ENTRY_TYPE,
    data,
  };
}

function message(text: string): unknown {
  return {
    type: "message",
    id: "u-1",
    parentId: "c-1",
    timestamp: "2026-01-02T03:04:07.000Z",
    message: { role: "user", content: [{ type: "text", text }], timestamp: 1700000000000 },
  };
}

describe("readSessionHeader channel marker", () => {
  it("reports the channel a session came from", () => {
    const filePath = writeSession([
      header(),
      sourceMarker(buildSessionSourceMarkerData("channel", "chan-1")),
      message("hi"),
    ]);

    expect(readSessionHeader(filePath)).toMatchObject({ source: "channel", channelId: "chan-1" });
  });

  it("reports no channel id for a session from another source", () => {
    const filePath = writeSession([header(), sourceMarker(buildSessionSourceMarkerData("web")), message("hi")]);

    expect(readSessionHeader(filePath)?.channelId).toBeUndefined();
  });
});
