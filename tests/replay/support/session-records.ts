import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MemoryDreamSessionRef } from "@/lib/shared/memory-dream";

export interface RecordedTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
}

export interface RecordedSessionInput {
  root: string;
  sessionId: string;
  cwd: string;
  updatedAt: string;
  turns: readonly RecordedTurn[];
}

export interface RecordedSession {
  sessionId: string;
  title: string;
  path: string;
  updatedAt: string;
}

export interface RecordedEntry {
  entryId: string;
  role: string;
  text: string;
}

export interface RecordedHit extends RecordedEntry {
  sessionId: string;
  sessionPath: string;
}

export function createReplayRoot(prefix: string, roots: string[]): string {
  const root = mkdtempSync(join(tmpdir(), `pi-work-replay-${prefix}-`));
  roots.push(root);
  return root;
}

export function removeReplayRoots(roots: string[]): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

function cwdSlug(cwd: string): string {
  return `${cwd.replace(/^\/+/, "").replace(/[^A-Za-z0-9]+/g, "-")}--`;
}

function titleOf(turns: readonly RecordedTurn[]): string {
  const first = turns.find((turn) => turn.role === "user") ?? turns[0];
  return (first?.text ?? "").split("\n")[0]?.trim() ?? "";
}

export function writeSessionRecord(input: RecordedSessionInput): RecordedSession {
  const dir = join(input.root, "sessions", cwdSlug(input.cwd));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${input.sessionId}.jsonl`);
  const lines = [
    JSON.stringify({
      type: "session",
      version: 3,
      id: input.sessionId,
      timestamp: input.updatedAt,
      cwd: input.cwd,
    }),
  ];
  let parentId: string | null = null;
  for (const turn of input.turns) {
    lines.push(
      JSON.stringify({
        type: "message",
        id: turn.id,
        parentId,
        timestamp: turn.timestamp,
        message: {
          role: turn.role,
          timestamp: Date.parse(turn.timestamp),
          content: [{ type: "text", text: turn.text }],
        },
      }),
    );
    parentId = turn.id;
  }
  writeFileSync(path, `${lines.join("\n")}\n`, "utf8");
  return {
    sessionId: input.sessionId,
    title: titleOf(input.turns),
    path,
    updatedAt: input.updatedAt,
  };
}

export function readSessionRecord(path: string): RecordedEntry[] {
  const entries: RecordedEntry[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    const entry = JSON.parse(line) as {
      type?: string;
      id?: string;
      message?: { role?: string; content?: Array<{ type?: string; text?: string }> };
    };
    if (entry.type !== "message" || typeof entry.id !== "string") continue;
    const text = (entry.message?.content ?? [])
      .filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join("\n");
    entries.push({ entryId: entry.id, role: entry.message?.role ?? "unknown", text });
  }
  return entries;
}

export function findRecordEntry(sessions: readonly RecordedSession[], needle: string): RecordedHit {
  const candidates: RecordedHit[] = [];
  for (const session of sessions) {
    for (const entry of readSessionRecord(session.path)) {
      if (entry.text.includes(needle)) {
        candidates.push({ ...entry, sessionId: session.sessionId, sessionPath: session.path });
      }
    }
  }
  const hit = candidates[0];
  if (hit === undefined) {
    throw new Error(`记录里找不到含「${needle}」的条目；候选 0 条`);
  }
  return hit;
}

export function recordSource(hit: RecordedHit): string {
  return `${hit.sessionId}:${hit.entryId}`;
}

export function toSessionRef(session: RecordedSession): MemoryDreamSessionRef {
  return {
    sessionId: session.sessionId,
    title: session.title,
    path: session.path,
    updatedAt: session.updatedAt,
  };
}
