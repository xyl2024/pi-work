import { createLogger } from "../logger";
import { runPromptInjectionAction, type PromptInjectionActionTarget } from "./injection-actions";

export type PromptInjectionHookName = "tool_result" | "turn_end";

export interface PromptInjectionHookRegistrations {
  onToolResult(handler: (event: unknown) => void): unknown;
  onTurnEnd(handler: (event: unknown) => void): unknown;
}

export interface PromptInjectionHookOptions {
  resolveTarget(): PromptInjectionActionTarget | null | undefined;
  onError?(hook: PromptInjectionHookName, error: unknown): void;
}

const log = createLogger("system-prompt-injections");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requestList(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function promptInjectionRequestsFromToolResult(event: unknown): unknown[] {
  if (!isRecord(event) || !isRecord(event.details)) return [];
  return requestList(event.details.promptInjection);
}

export function promptInjectionRequestsFromTurnEnd(event: unknown): unknown[] {
  if (!isRecord(event)) return [];
  return requestList(event.promptInjection);
}

function report(options: PromptInjectionHookOptions, hook: PromptInjectionHookName, error: unknown): void {
  try {
    if (options.onError) options.onError(hook, error);
    else log.warn("prompt injection hook failed", { hook, error: String(error) });
  } catch {}
}

export function registerAgentLoopPromptInjectionHooks(
  registrations: PromptInjectionHookRegistrations,
  options: PromptInjectionHookOptions,
): void {
  const apply = (hook: PromptInjectionHookName, event: unknown): void => {
    try {
      const requests =
        hook === "tool_result"
          ? promptInjectionRequestsFromToolResult(event)
          : promptInjectionRequestsFromTurnEnd(event);
      if (requests.length === 0) return;
      const target = options.resolveTarget();
      if (!target) return;
      for (const request of requests) {
        const outcome = runPromptInjectionAction(target, request);
        if (!outcome.ok) report(options, hook, new Error(outcome.message));
      }
    } catch (error) {
      report(options, hook, error);
    }
  };
  registrations.onToolResult((event) => apply("tool_result", event));
  registrations.onTurnEnd((event) => apply("turn_end", event));
}
