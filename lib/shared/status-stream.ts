import type { CwdStatus, GlobalStatus, SessionStatus } from "./status-stream-types";

export type StatusTopic = "global" | "session" | `cwd:${string}`;

export const STATUS_FRAME_TYPES = ["global", "session", "cwd"] as const;

export type StatusFrameType = (typeof STATUS_FRAME_TYPES)[number];

const CWD_TOPIC_PREFIX = "cwd:";

export interface GlobalStatusFrame {
  type: "global";
  revision: number;
  status: GlobalStatus;
}

export interface SessionStatusFrame {
  type: "session";
  revision: number;
  status: SessionStatus;
}

export interface CwdStatusFrame {
  type: "cwd";
  topic: `cwd:${string}`;
  revision: number;
  status: CwdStatus;
}

export type StatusFrame = GlobalStatusFrame | SessionStatusFrame | CwdStatusFrame;

export function cwdTopic(cwd: string): `cwd:${string}` {
  return `${CWD_TOPIC_PREFIX}${cwd}`;
}

export function cwdOfTopic(topic: `cwd:${string}`): string {
  return topic.slice(CWD_TOPIC_PREFIX.length);
}

export function parseStatusTopic(raw: string): StatusTopic | null {
  if (raw === "global" || raw === "session") return raw;
  if (!raw.startsWith(CWD_TOPIC_PREFIX)) return null;
  if (raw.length === CWD_TOPIC_PREFIX.length) return null;
  return raw as `cwd:${string}`;
}

function decodeTopicSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function parseStatusTopics(values: readonly string[]): StatusTopic[] {
  const topics: StatusTopic[] = [];
  for (const value of values) {
    const decoded = decodeTopicSegment(value);
    const topic = decoded === null ? null : parseStatusTopic(decoded);
    if (topic !== null && !topics.includes(topic)) topics.push(topic);
  }
  return topics;
}

export function statusTopicsOfUrl(url: string): StatusTopic[] {
  const queryStart = url.indexOf("?");
  if (queryStart === -1) return [];
  const values: string[] = [];
  for (const pair of url.slice(queryStart + 1).split("&")) {
    const equals = pair.indexOf("=");
    if (equals === -1) continue;
    if (pair.slice(0, equals) !== "topics") continue;
    values.push(pair.slice(equals + 1));
  }
  return parseStatusTopics(values);
}

function topicRank(topic: StatusTopic): number {
  if (topic === "global") return 0;
  if (topic === "session") return 1;
  return 2;
}

export function statusTopicsQuery(topics: readonly StatusTopic[]): string {
  return [...topics]
    .sort((left, right) => topicRank(left) - topicRank(right) || (left < right ? -1 : left > right ? 1 : 0))
    .map((topic) => `topics=${encodeURIComponent(topic)}`)
    .join("&");
}

export function statusFrame(topic: StatusTopic, revision: number, status: unknown): StatusFrame {
  if (topic === "global") return { type: "global", revision, status: status as GlobalStatus };
  if (topic === "session") return { type: "session", revision, status: status as SessionStatus };
  return { type: "cwd", topic, revision, status: status as CwdStatus };
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function decodeGlobal(frame: Record<string, unknown>, revision: number): GlobalStatusFrame {
  return { type: "global", revision, status: frame.status as GlobalStatus };
}

function decodeSession(frame: Record<string, unknown>, revision: number): SessionStatusFrame {
  return { type: "session", revision, status: frame.status as SessionStatus };
}

function decodeCwd(frame: Record<string, unknown>, revision: number): CwdStatusFrame | null {
  const topic = typeof frame.topic === "string" ? parseStatusTopic(frame.topic) : null;
  if (topic === null || topic === "global" || topic === "session") return null;
  return { type: "cwd", topic, revision, status: frame.status as CwdStatus };
}

export function decodeStatusFrame(raw: unknown): StatusFrame | null {
  if (!isRecord(raw)) return null;
  if (!isRevision(raw.revision)) return null;
  if (!isRecord(raw.status)) return null;
  const type = raw.type;
  if (typeof type !== "string" || !STATUS_FRAME_TYPES.includes(type as StatusFrameType)) return null;
  const revision = raw.revision;
  const frameType = type as StatusFrameType;
  switch (frameType) {
    case "global":
      return decodeGlobal(raw, revision);
    case "session":
      return decodeSession(raw, revision);
    case "cwd":
      return decodeCwd(raw, revision);
    default: {
      const exhaustive: never = frameType;
      return exhaustive;
    }
  }
}
