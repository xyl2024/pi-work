import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { dataPath } from "./data-dir";

const SIDE_CAR_DIR_NAME = "session-tools";
const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

function getSideCarDir(): string {
  return dataPath(SIDE_CAR_DIR_NAME);
}

function safeIdOrNull(sessionId: string): string | null {
  if (typeof sessionId !== "string" || sessionId.length < 4) return null;
  return SAFE_ID_RE.test(sessionId) ? sessionId : null;
}

export function deleteSessionToolSelection(sessionId: string): void {
  const id = safeIdOrNull(sessionId);
  if (id === null) return;
  try {
    unlinkSync(join(getSideCarDir(), `${id}.json`));
  } catch {}
}
