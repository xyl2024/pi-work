import {
  isPromptInjectionScope,
  type PromptInjectionEntry,
  type PromptInjectionScope,
} from "../../shared/system-prompt-injections";
import { createLogger } from "../logger";
import { getRpcSession } from "../session-registry";
import type { PromptInjectionClearFilter, PromptInjectionRegistration } from "./injections";

export const PROMPT_INJECTION_COMMAND = "prompt_injection";

export interface PromptInjectionActionTarget {
  registerPromptInjection(input: PromptInjectionRegistration): PromptInjectionEntry;
  revokePromptInjection(id: string): PromptInjectionEntry | null;
  clearPromptInjections(filter?: PromptInjectionClearFilter): PromptInjectionEntry[];
  listPromptInjections(): PromptInjectionEntry[];
}

export type PromptInjectionActionRequest =
  | { action: "register"; id: string; text: string; scope: PromptInjectionScope; source: string }
  | { action: "revoke"; id: string }
  | { action: "clear"; source?: string; scope?: PromptInjectionScope }
  | { action: "list" };

export type PromptInjectionActionErrorCode = "invalid_input" | "session_unavailable" | "action_failed";

export type PromptInjectionActionOutcome =
  | { ok: true; action: "register"; id: string; scope: PromptInjectionScope; entry: PromptInjectionEntry }
  | { ok: true; action: "revoke"; entry: PromptInjectionEntry | null }
  | { ok: true; action: "clear"; entries: PromptInjectionEntry[] }
  | { ok: true; action: "list"; entries: PromptInjectionEntry[] }
  | { ok: false; code: PromptInjectionActionErrorCode; message: string };

type ParsedPromptInjectionAction = { ok: true; request: PromptInjectionActionRequest } | { ok: false; message: string };

const log = createLogger("system-prompt-injections");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function parsePromptInjectionAction(raw: unknown): ParsedPromptInjectionAction {
  if (!isRecord(raw)) return { ok: false, message: "Prompt injection action must be an object" };
  const action = raw.action;
  if (action === "register") {
    if (!nonEmptyString(raw.id)) return { ok: false, message: "Prompt injection requires a non-empty id" };
    if (!nonEmptyString(raw.text)) return { ok: false, message: "Prompt injection requires non-empty text" };
    if (!nonEmptyString(raw.source)) return { ok: false, message: "Prompt injection requires a non-empty source" };
    if (!isPromptInjectionScope(raw.scope)) {
      return { ok: false, message: `Unknown prompt injection scope: ${String(raw.scope)}` };
    }
    return {
      ok: true,
      request: { action: "register", id: raw.id, text: raw.text, scope: raw.scope, source: raw.source },
    };
  }
  if (action === "revoke") {
    if (!nonEmptyString(raw.id)) return { ok: false, message: "Prompt injection revoke requires a non-empty id" };
    return { ok: true, request: { action: "revoke", id: raw.id } };
  }
  if (action === "clear") {
    if (raw.source !== undefined && !nonEmptyString(raw.source)) {
      return { ok: false, message: "Prompt injection clear source must be a non-empty string" };
    }
    if (raw.scope !== undefined && !isPromptInjectionScope(raw.scope)) {
      return { ok: false, message: `Unknown prompt injection scope: ${String(raw.scope)}` };
    }
    return {
      ok: true,
      request: {
        action: "clear",
        ...(raw.source !== undefined ? { source: raw.source } : {}),
        ...(raw.scope !== undefined ? { scope: raw.scope } : {}),
      },
    };
  }
  if (action === "list") return { ok: true, request: { action: "list" } };
  return { ok: false, message: `Unknown prompt injection action: ${String(action)}` };
}

export function runPromptInjectionAction(
  target: PromptInjectionActionTarget,
  raw: unknown,
): PromptInjectionActionOutcome {
  const parsed = parsePromptInjectionAction(raw);
  if (!parsed.ok) return { ok: false, code: "invalid_input", message: parsed.message };
  const request = parsed.request;
  try {
    switch (request.action) {
      case "register": {
        const entry = target.registerPromptInjection(request);
        return { ok: true, action: "register", id: entry.id, scope: entry.scope, entry };
      }
      case "revoke":
        return { ok: true, action: "revoke", entry: target.revokePromptInjection(request.id) };
      case "clear":
        return {
          ok: true,
          action: "clear",
          entries: target.clearPromptInjections({
            ...(request.source !== undefined ? { source: request.source } : {}),
            ...(request.scope !== undefined ? { scope: request.scope } : {}),
          }),
        };
      case "list":
        return { ok: true, action: "list", entries: target.listPromptInjections() };
    }
  } catch (error) {
    return { ok: false, code: "action_failed", message: errorMessage(error) };
  }
}

function isOutcome(value: unknown): value is PromptInjectionActionOutcome {
  return isRecord(value) && typeof value.ok === "boolean";
}

export async function promptInjectionAction(sessionId: string, raw: unknown): Promise<PromptInjectionActionOutcome> {
  const parsed = parsePromptInjectionAction(raw);
  if (!parsed.ok) return { ok: false, code: "invalid_input", message: parsed.message };
  const session = nonEmptyString(sessionId) ? getRpcSession(sessionId) : undefined;
  if (!session || !session.isAlive()) {
    return {
      ok: false,
      code: "session_unavailable",
      message: `No live session for prompt injection: ${nonEmptyString(sessionId) ? sessionId : "(empty id)"}`,
    };
  }
  try {
    const result = await session.send({ type: PROMPT_INJECTION_COMMAND, ...parsed.request });
    if (isOutcome(result)) return result;
    return { ok: false, code: "action_failed", message: "The session returned no prompt injection outcome" };
  } catch (error) {
    log.warn("prompt injection action failed", { sessionId, error: errorMessage(error) });
    return { ok: false, code: "action_failed", message: errorMessage(error) };
  }
}
