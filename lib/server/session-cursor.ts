export interface SessionCursor {
  modified: string;
  id: string;
}

export function encodeSessionCursor(cursor: SessionCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeSessionCursor(raw: string): SessionCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<SessionCursor>;
    if (typeof parsed.modified === "string" && typeof parsed.id === "string") {
      return { modified: parsed.modified, id: parsed.id };
    }
  } catch {}
  return null;
}
