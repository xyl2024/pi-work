import { usefulTips } from "./i18n-dict/useful-tips";

export const TIP_MAX_LENGTH = 200;
export const TIPS_MAX_COUNT = 50;

export const DEFAULT_TIP_KEYS: readonly string[] = Object.keys(usefulTips);

export function pickNextTipIndex(currentIndex: number, count: number): number {
  if (count <= 0) return -1;
  if (count === 1) return 0;
  let next = Math.floor(Math.random() * (count - 1));
  if (next >= currentIndex) next += 1;
  return next;
}

export function tipsValidationError(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) return "tips must be an array or null";
  if (raw.length > TIPS_MAX_COUNT) {
    return `tips must have at most ${TIPS_MAX_COUNT} items`;
  }
  for (const item of raw) {
    if (typeof item !== "string") {
      return "tips items must be strings";
    }
    const trimmed = item.trim();
    if (!trimmed) {
      return "tips items must be non-empty";
    }
    if (trimmed.length > TIP_MAX_LENGTH) {
      return `tips items must be at most ${TIP_MAX_LENGTH} characters`;
    }
  }
  return null;
}

export function parseTips(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}
