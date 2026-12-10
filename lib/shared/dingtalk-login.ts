import type { DingTalkAuthSnapshot } from "./dingtalk-auth";

export type DingTalkLoginPhase = "waiting" | "signed-in" | "failed";

export const DINGTALK_LOGIN_PHASES: readonly DingTalkLoginPhase[] = [
  "waiting",
  "signed-in",
  "failed",
];

export interface DingTalkLoginFrame {
  sessionId: number;
  chunk: string;
  cursor: number;
  pending: boolean;
  exitCode: number | null;
  phase: DingTalkLoginPhase;
  detail: string | null;
  auth: DingTalkAuthSnapshot | null;
}

export interface DingTalkLoginDisplay {
  code: string | null;
  url: string | null;
}

const URL_PATTERN = /https?:\/\/[^\s<>"'`）)，。]+/g;
const URL_CODE_PARAMS: readonly string[] = ["user_code", "usercode", "code"];
const CODE_KEYWORDS = /(授权码|验证码|确认码|\bcode\b)/i;
const CODE_TOKEN = /\b[A-Z0-9]{4,16}(?:-[A-Z0-9]{4,16}){0,3}\b/;
const EMPTY: DingTalkLoginDisplay = { code: null, url: null };

export function selectDingTalkLoginDisplay(text: string): DingTalkLoginDisplay {
  const url = selectDingTalkLoginUrl(text);
  const fromUrl = url === null ? null : selectCodeFromUrl(url);
  const code = fromUrl ?? selectCodeFromText(text);
  if (url === null && code === null) return EMPTY;
  return { code, url };
}

export function selectDingTalkLoginUrl(text: string): string | null {
  const matches = [...text.matchAll(URL_PATTERN)];
  if (matches.length === 0) return null;
  return matches[matches.length - 1][0];
}

function selectCodeFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  for (const name of URL_CODE_PARAMS) {
    const value = parsed.searchParams.get(name);
    if (value !== null && value.trim() !== "") return value.trim();
  }
  return null;
}

function selectCodeFromText(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    if (!CODE_KEYWORDS.test(line)) continue;
    const token = CODE_TOKEN.exec(line.replace(URL_PATTERN, " "));
    if (token !== null) return token[0];
  }
  return null;
}
