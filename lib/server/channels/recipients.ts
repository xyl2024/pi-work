import { db } from "./db";

export interface ChannelRecipient {
  userId: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

function ensureTable(): void {
  db().exec(`CREATE TABLE IF NOT EXISTS channel_recipients (
    channel_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (channel_id, user_id)
  );`);
}

export function rememberRecipient(channelId: string, userId: string): void {
  const at = new Date().toISOString();
  try {
    ensureTable();
    db()
      .prepare(
        `INSERT INTO channel_recipients (channel_id, user_id, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (channel_id, user_id) DO UPDATE SET last_seen_at = excluded.last_seen_at`,
      )
      .run(channelId, userId, at, at);
  } catch {}
}

export function listRecipients(channelId: string, limit = 10): ChannelRecipient[] {
  try {
    ensureTable();
    const rows = db()
      .prepare(
        "SELECT user_id, first_seen_at, last_seen_at FROM channel_recipients WHERE channel_id = ? ORDER BY last_seen_at DESC LIMIT ?",
      )
      .all(channelId, limit) as Array<{ user_id: string; first_seen_at: string; last_seen_at: string }>;
    return rows.map((row) => ({ userId: row.user_id, firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at }));
  } catch {
    return [];
  }
}
