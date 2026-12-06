import type { SandboxMode } from "../../shared/sandbox-policy";
import { sandboxDenialText } from "../../shared/sandbox-denial";
import type { ConfineResult, SandboxEnforcement } from "./contracts";
import { writableRootsAllow, type ResolvedSandboxPolicy } from "./policy";

interface BackendDialect {
  readonly denial: readonly string[];
  readonly failure: readonly string[];
}

const DIALECTS: Record<string, BackendDialect> = {
  bwrap: { denial: ["read-only file system"], failure: ["bwrap:"] },
  seatbelt: { denial: [], failure: ["sandbox-exec:"] },
};

const SEATBELT_EPERM = "operation not permitted";

export type SandboxStderrVerdict = "denied" | "backend-failed" | "none";

export function classifySandboxStderr(
  backend: string | null,
  stderrTail: string,
  policy: ResolvedSandboxPolicy,
): SandboxStderrVerdict {
  if (backend === null) return "none";
  const dialect = DIALECTS[backend];
  if (!dialect) return "none";
  const text = stderrTail.toLowerCase();
  if (dialect.denial.some((signature) => text.includes(signature))) return "denied";
  if (dialect.failure.some((signature) => text.includes(signature))) return "backend-failed";
  if (backend === "seatbelt" && seatbeltDenied(stderrTail, policy)) return "denied";
  return "none";
}

function seatbeltDenied(stderrTail: string, policy: ResolvedSandboxPolicy): boolean {
  return stderrTail
    .split("\n")
    .filter((line) => line.toLowerCase().includes(SEATBELT_EPERM))
    .some((line) => pathsIn(line).some((path) => !writableRootsAllow(policy.writableRoots, path)));
}

function pathsIn(line: string): string[] {
  return (line.match(/\/[^\s'"`:()]+/g) ?? []).map((path) => path.replace(/[.,;]+$/, ""));
}

export type SandboxFailureKind = "no-backend" | "backend-failed";

export interface SandboxCallReport {
  readonly mode: SandboxMode;
  readonly denied: boolean;
  readonly enforcement: SandboxEnforcement;
  readonly failure: SandboxFailureKind | null;
  readonly note: string | null;
}

export function sandboxRefusalReport(
  mode: SandboxMode,
  refusal: Exclude<ConfineResult, { kind: "confined" }>,
): SandboxCallReport {
  if (refusal.kind === "no-backend") {
    return { mode, denied: false, enforcement: "none", failure: "no-backend", note: sandboxUnavailableMessage(refusal.reason) };
  }
  return {
    mode,
    denied: false,
    enforcement: "none",
    failure: "backend-failed",
    note: sandboxBackendFailedMessage(refusal.backend, refusal.reason),
  };
}

export function sandboxDenialReport(input: {
  mode: SandboxMode;
  enforcement: SandboxEnforcement;
  detail?: string;
}): SandboxCallReport {
  const detail = input.detail ? `\n${input.detail}` : "";
  return {
    mode: input.mode,
    denied: true,
    enforcement: input.enforcement,
    failure: null,
    note: `${sandboxDenialText(input.mode)}${detail}`,
  };
}

export function sandboxHandedOffReport(
  policy: ResolvedSandboxPolicy,
  enforcement: SandboxEnforcement,
): SandboxCallReport {
  return { mode: policy.mode, denied: false, enforcement, failure: null, note: null };
}

export interface SandboxToolRefusal {
  content: { type: "text"; text: string }[];
  details: undefined;
  isError: true;
  structuredContent?: { sandbox: SandboxStructuredField };
}

export type SandboxStructuredField = {
  readonly mode: SandboxMode;
  readonly denied: boolean;
  readonly enforcement: SandboxEnforcement;
  readonly failure: SandboxFailureKind | null;
};

export function sandboxField(report: SandboxCallReport): SandboxStructuredField {
  return {
    mode: report.mode,
    denied: report.denied,
    enforcement: report.enforcement,
    failure: report.failure,
  };
}

function refusal(text: string): SandboxToolRefusal {
  return { content: [{ type: "text", text }], details: undefined, isError: true };
}

export function sandboxParameterErrorResult(text: string): SandboxToolRefusal {
  return refusal(text);
}

export interface SandboxReportedResult {
  content: readonly { type: string; text?: string }[];
  isError?: boolean;
  structuredContent?: unknown;
}

export function applySandboxReport<T extends SandboxReportedResult>(
  result: T,
  report: SandboxCallReport | null,
): T {
  if (!report) return result;
  const structuredContent = {
    ...((result.structuredContent as Record<string, unknown> | undefined) ?? {}),
    sandbox: sandboxField(report),
  };
  const note = report.note;
  if (note === null) return { ...result, structuredContent };
  if (report.failure !== null) {
    return { ...result, isError: true, content: [{ type: "text", text: note }], structuredContent };
  }
  if (report.denied) {
    const text = result.content.map((part) => part.text ?? "").join("\n");
    return {
      ...result,
      isError: true,
      content: [{ type: "text", text: text ? `${text}\n\n${note}` : note }],
      structuredContent,
    };
  }
  return { ...result, structuredContent };
}

export function withSandboxNotice<T extends SandboxReportedResult>(result: T, notice: string | null): T {
  if (notice === null) return result;
  const text = result.content.map((part) => part.text ?? "").join("\n");
  return { ...result, content: [{ type: "text", text: text ? `${text}\n\n${notice}` : notice }] };
}

export function sandboxRefusalResult(report: SandboxCallReport): SandboxToolRefusal {
  return { ...refusal(report.note ?? ""), structuredContent: { sandbox: sandboxField(report) } };
}

export function sandboxUnavailableMessage(reason: string): string {
  return [
    "[sandbox: unavailable]",
    `This platform has no working sandbox backend (${reason}), so the command was not executed. Tell the user that commands cannot run here until a sandbox backend is available; do not retry the same command or drop the sandbox.`,
  ].join("\n");
}

export function sandboxBackendFailedMessage(backend: string, reason: string): string {
  return [
    "[sandbox: backend failed]",
    `The sandbox backend (${backend}) failed before the command started (${reason}), so the command was not executed. This is an environment problem, not a policy decision: do not change the command or its sandbox mode, and tell the user.`,
  ].join("\n");
}
