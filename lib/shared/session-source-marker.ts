export const SESSION_SOURCE_ENTRY_TYPE = "pi_work_session_source";

export type SessionSourceKind = "web" | "h5" | "scheduled" | "subagent" | "dreaming" | "channel";

export type RuntimeSessionSource = "user" | "scheduled" | "subagent" | "h5" | "dreaming" | "channel";

export const DEFAULT_SESSION_SOURCE: SessionSourceKind = "web";

export const SESSION_SOURCE_KINDS: readonly SessionSourceKind[] = [
  "web",
  "h5",
  "scheduled",
  "subagent",
  "dreaming",
  "channel",
];

export interface SessionSourceMarkerData {
  version: 1;
  source: SessionSourceKind;
  channelId?: string;
}

export function isBackgroundSessionSource(source: string): boolean {
  return source === "scheduled" || source === "subagent" || source === "dreaming";
}

export function isSessionSourceKind(value: unknown): value is SessionSourceKind {
  return (SESSION_SOURCE_KINDS as readonly unknown[]).includes(value);
}

export function isSessionSourceMarkerData(value: unknown): value is SessionSourceMarkerData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  if (data.version !== 1 || !isSessionSourceKind(data.source)) return false;
  return data.channelId === undefined || typeof data.channelId === "string";
}

export function buildSessionSourceMarkerData(
  source: SessionSourceKind,
  channelId?: string | null,
): SessionSourceMarkerData {
  const data: SessionSourceMarkerData = { version: 1, source };
  if (source === "channel" && channelId) data.channelId = channelId;
  return data;
}

export function runtimeSourceToSessionSource(source: RuntimeSessionSource): SessionSourceKind {
  if (source === "user") return "web";
  return source;
}

export function sessionSourceOf(source: SessionSourceKind | undefined): SessionSourceKind {
  return source ?? DEFAULT_SESSION_SOURCE;
}

export function parseSessionSourceList(raw: string | null | undefined): SessionSourceKind[] | null | undefined {
  if (raw === null || raw === undefined) return null;
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const kinds: SessionSourceKind[] = [];
  for (const part of parts) {
    if (!isSessionSourceKind(part)) return undefined;
    if (!kinds.includes(part)) kinds.push(part);
  }
  return kinds;
}

export function matchesSessionSources(
  source: SessionSourceKind | undefined,
  sources: readonly SessionSourceKind[] | null | undefined,
): boolean {
  if (!sources || sources.length === 0) return true;
  return sources.includes(sessionSourceOf(source));
}
