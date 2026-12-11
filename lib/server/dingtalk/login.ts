import {
  unreadableDingTalkStatus,
  type DingTalkAuthSnapshot,
} from "@/lib/shared/dingtalk-auth";
import type { DingTalkLoginFrame, DingTalkLoginPhase } from "@/lib/shared/dingtalk-login";
import { errorMessage } from "@/lib/shared/error-message";
import { defaultDingTalkDwsRunner, type DingTalkDwsExit, type DingTalkDwsGateway } from "./dws";
import { readDingTalkAuthStatus } from "./status";

export const DWS_AUTH_LOGIN_ARGV = ["auth", "login", "--device"] as const;

export const DINGTALK_LOGIN_MAX_CHARS = 64 * 1024;
export const DINGTALK_LOGIN_MAX_SESSIONS = 4;
export const DINGTALK_LOGIN_MAX_READS_AFTER_SETTLE = 8;
const STDERR_TAIL_CHARS = 2000;

interface DingTalkLoginSession {
  id: number;
  output: string;
  pending: boolean;
  exitCode: number | null;
  phase: DingTalkLoginPhase;
  detail: string | null;
  auth: DingTalkAuthSnapshot | null;
  reads: number;
  cancel: () => void;
}

const sessions: DingTalkLoginSession[] = [];
let nextSessionId = 1;

export function startDingTalkLogin(
  dws: DingTalkDwsGateway = defaultDingTalkDwsRunner,
): DingTalkLoginFrame {
  const running = sessions.find((session) => session.pending);
  if (running !== undefined) return frameFor(running, 0);
  const session: DingTalkLoginSession = {
    id: nextSessionId,
    output: "",
    pending: true,
    exitCode: null,
    phase: "waiting",
    detail: null,
    auth: null,
    reads: 0,
    cancel: () => {},
  };
  nextSessionId += 1;
  sessions.push(session);
  evictSessions();
  const stream = dws.stream(DWS_AUTH_LOGIN_ARGV, {
    onStderr: (chunk) => appendOutput(session, chunk),
  });
  session.cancel = stream.cancel;
  void stream.exited.then((exit) => finish(session, exit, dws));
  return frameFor(session, 0);
}

export function readDingTalkLogin(sessionId: number, cursor: number): DingTalkLoginFrame | null {
  const session = sessions.find((item) => item.id === sessionId);
  if (session === undefined) return null;
  if (!session.pending) {
    session.reads += 1;
    if (session.reads > DINGTALK_LOGIN_MAX_READS_AFTER_SETTLE) {
      drop(session);
      return null;
    }
  }
  return frameFor(session, cursor);
}

export function clearDingTalkLoginSessions(): void {
  for (const session of sessions.splice(0, sessions.length)) {
    if (session.pending) session.cancel();
  }
}

async function finish(
  session: DingTalkLoginSession,
  exit: DingTalkDwsExit,
  dws: DingTalkDwsGateway,
): Promise<void> {
  session.exitCode = exit.exitCode;
  const auth = await readAuth(dws);
  session.auth = auth;
  const signedIn = exit.exitCode === 0 && auth.phase === "signed-in";
  session.phase = signedIn ? "signed-in" : "failed";
  session.detail = signedIn ? null : failureDetail(session, exit, auth);
  session.pending = false;
}

async function readAuth(dws: DingTalkDwsGateway): Promise<DingTalkAuthSnapshot> {
  try {
    return await readDingTalkAuthStatus(dws);
  } catch (error) {
    return unreadableDingTalkStatus(errorMessage(error));
  }
}

function failureDetail(
  session: DingTalkLoginSession,
  exit: DingTalkDwsExit,
  auth: DingTalkAuthSnapshot,
): string | null {
  const tail = tailOf(session.output);
  if (tail !== null) return tail;
  if (exit.notFound) return null;
  return auth.reason ?? auth.detail;
}

function tailOf(output: string): string | null {
  const trimmed = output.trim();
  if (trimmed === "") return null;
  return trimmed.length <= STDERR_TAIL_CHARS
    ? trimmed
    : trimmed.slice(trimmed.length - STDERR_TAIL_CHARS);
}

function appendOutput(session: DingTalkLoginSession, chunk: string): void {
  session.output += chunk;
  if (session.output.length <= DINGTALK_LOGIN_MAX_CHARS) return;
  session.output = session.output.slice(session.output.length - DINGTALK_LOGIN_MAX_CHARS);
}

function frameFor(session: DingTalkLoginSession, cursor: number): DingTalkLoginFrame {
  const from = Math.min(Math.max(cursor, 0), session.output.length);
  return {
    sessionId: session.id,
    chunk: session.output.slice(from),
    cursor: session.output.length,
    pending: session.pending,
    exitCode: session.exitCode,
    phase: session.phase,
    detail: session.detail,
    auth: session.auth,
  };
}

function evictSessions(): void {
  while (sessions.length > DINGTALK_LOGIN_MAX_SESSIONS) {
    const oldest = sessions[0];
    sessions.shift();
    if (oldest.pending) oldest.cancel();
  }
}

function drop(session: DingTalkLoginSession): void {
  const index = sessions.indexOf(session);
  if (index >= 0) sessions.splice(index, 1);
}
