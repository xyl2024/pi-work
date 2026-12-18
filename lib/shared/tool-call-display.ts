import { getFileName, joinFilePath, normalizeFilePathSlashes } from "./file-paths";
import { LEGACY_SPAWN_SUBAGENT_TOOL_NAME, SUBAGENT_TOOL_NAME } from "./subagent";
import { CELEBRATE_TOOL_NAME } from "./celebrate-tool-types";
import { ASK_USER_QUESTIONS_TOOL_NAME } from "./ask-user-questions-tool-types";
import {
  WAIT_COMMAND_TOOL_NAME,
  type BackgroundCommandStatus,
  type WaitCommandDetails,
} from "./wait-command-tool-types";
import { PI_WORK_UI_TOOL_NAME } from "./pi-work-ui-tool-types";
import { formatToolDuration } from "./tool-duration";
import { extractMessageImages, extractToolResultContent } from "./message-content";
import { extractEditDiffStats, extractWriteDiffStats, type ToolDiffStats } from "./tool-diff-stats";
import type { TextContent, ToolCallContent, ToolResultMessage } from "./types";

export type ToolCallKind = "read" | "file-mutation" | "shell" | "other";

export function classifyToolCall(toolName: string): ToolCallKind {
  switch (toolName) {
    case "read":
      return "read";
    case "edit":
    case "write":
      return "file-mutation";
    case "bash":
    case "powershell":
      return "shell";
    default:
      return "other";
  }
}

export function toolCallDiffStats(
  toolCall: Pick<ToolCallContent, "toolName" | "input">,
  result?: ToolResultMessage,
): ToolDiffStats | null {
  if (result?.isError) return null;
  switch (toolCall.toolName) {
    case "edit":
      return extractEditDiffStats(result?.details);
    case "write":
      return extractWriteDiffStats(toolCall.input);
    default:
      return null;
  }
}

export function isToolResultEmpty(result?: ToolResultMessage): boolean {
  if (!result) return false;
  if (extractMessageImages(result).length > 0) return false;
  const text = result.content
    .filter((item): item is TextContent => item.type === "text")
    .map((item) => item.text)
    .join("\n")
    .trim();
  return text === "" || text === "(no output)";
}

const PREVIEW_PART_LIMIT = 80;
const PREVIEW_TOTAL_LIMIT = 160;

function previewPart(value: unknown): string {
  return String(value).slice(0, PREVIEW_PART_LIMIT);
}

function firstLine(value: string): string {
  return value.split("\n")[0].trim();
}

function firstCodeLine(value: string): string {
  return (
    value
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? ""
  );
}

type SubagentAction = "spawn" | "continue" | "wait" | "cancel" | "list" | "get";

const SUBAGENT_ACTION_LABEL_KEYS: Record<SubagentAction, string> = {
  spawn: "Spawn subagent",
  continue: "Continue subagent",
  wait: "Wait for subagent",
  cancel: "Cancel subagent",
  get: "Get subagent messages",
  list: "List subagents",
};

function subagentLabelKey(toolName: string, input: unknown): string {
  const action = subagentActionOf(input);
  if (action) return SUBAGENT_ACTION_LABEL_KEYS[action];
  return toolName === LEGACY_SPAWN_SUBAGENT_TOOL_NAME ? SUBAGENT_ACTION_LABEL_KEYS.spawn : "Subagent";
}

function subagentActionOf(input: unknown): SubagentAction | null {
  if (!input || typeof input !== "object") return null;
  const action = (input as Record<string, unknown>).action;
  return action === "spawn" ||
    action === "continue" ||
    action === "wait" ||
    action === "cancel" ||
    action === "list" ||
    action === "get"
    ? action
    : null;
}

function subagentPreviewParts(
  action: SubagentAction | null,
  record: Record<string, unknown>,
  str: (value: unknown) => string,
): string[] {
  switch (action) {
    case "continue":
      return [str(record.description) || str(record.session_id)];
    case "wait":
    case "cancel":
      return [str(record.task_id)];
    case "list":
      return [str(record.status)];
    case "get":
      return [str(record.task_id) || str(record.session_id)];
    case "spawn":
    default:
      return [str(record.subagent_name) || str(record.subagentType), str(record.description)];
  }
}

const PREVIEW_FALLBACK_KEYS = ["command", "path", "file_path", "pattern", "query", "symbol", "action", "url", "name"];

function fallbackPreviewParts(record: Record<string, unknown>, keys: string[]): string[] {
  const fallbackKey = PREVIEW_FALLBACK_KEYS.find((k) => k in record) ?? keys[0];
  return [String(record[fallbackKey])];
}

const PI_WORK_PLATFORM_TOOL_PREFIX = "pi_work_";

function piWorkPlatformTool(toolName: string): boolean {
  return toolName.startsWith(PI_WORK_PLATFORM_TOOL_PREFIX) && toolName !== PI_WORK_UI_TOOL_NAME;
}

function piWorkToolPreviewParts(
  record: Record<string, unknown>,
  keys: string[],
  str: (value: unknown) => string,
): string[] {
  const preferred = ["query", "name", "taskId", "sessionId", "cwd", "recipientId", "recipient", "channelId", "text"];
  const key = preferred.find((candidate) => str(record[candidate]) !== "");
  return key ? [str(record[key])] : fallbackPreviewParts(record, keys);
}

export function getToolPreview(block: { input?: unknown; toolName?: string }): string {
  const input = block.input;
  if (!input || typeof input !== "object") return "";
  const keys = Object.keys(input as Record<string, unknown>);
  if (keys.length === 0) return "";

  const record = input as Record<string, unknown>;
  const str = (v: unknown): string => (typeof v === "string" && v.length > 0 ? v : "");

  let parts: string[];
  switch (block.toolName) {
    case "find":
    case "grep": {
      parts = [str(record.path), str(record.pattern)];
      break;
    }
    case "read":
    case "write":
    case "edit":
    case "ls": {
      parts = [str(record.path)];
      break;
    }
    case "bash":
    case "powershell": {
      parts = [str(record.description) || firstLine(str(record.command))];
      break;
    }
    case SUBAGENT_TOOL_NAME: {
      parts = subagentPreviewParts(subagentActionOf(input), record, str);
      break;
    }
    case WAIT_COMMAND_TOOL_NAME: {
      parts = [str(record.job_id)];
      break;
    }
    case LEGACY_SPAWN_SUBAGENT_TOOL_NAME: {
      parts = [subagentNameOf(record), str(record.description)];
      break;
    }
    case "codemode": {
      parts = [str(record.description) || firstCodeLine(str(record.code))];
      break;
    }
    case "tool_search": {
      parts = [str(record.query).trim()];
      break;
    }
    default: {
      parts =
        block.toolName && piWorkPlatformTool(block.toolName)
          ? piWorkToolPreviewParts(record, keys, str)
          : fallbackPreviewParts(record, keys);
    }
  }

  return parts
    .filter((p) => p.length > 0)
    .map(previewPart)
    .join(" · ")
    .slice(0, PREVIEW_TOTAL_LIMIT);
}

export type ToolCallStatus = "running" | "success" | "error";

export type ToolIconName =
  | "square-terminal"
  | "file-text"
  | "file-pen"
  | "file-plus"
  | "search"
  | "globe"
  | "bot"
  | "puzzle"
  | "party-popper"
  | "message-circle-question"
  | "hourglass"
  | "circle-stop"
  | "list"
  | "layout-dashboard"
  | "blocks";

export interface DiffLine {
  kind: "added" | "removed";
  text: string;
}

export interface WaitCommandJobView {
  jobId: string;
  state: BackgroundCommandStatus;
  exitCode: number | null;
  elapsed: string;
  command: string;
}

export interface CodemodeNestedCallView {
  id: string;
  name: string;
  args: string;
  status: "running" | "ok" | "error" | "cancelled";
  duration: string | null;
  error: string | null;
  cost: string | null;
}

export type ToolPanel =
  | {
      kind: "shell";
      cwdName: string;
      timeout: string | null;
      command: string;
      language: "bash" | "powershell";
      output: string | null;
      outputEmpty: boolean;
      jobId: string | null;
    }
  | {
      kind: "wait-command";
      jobId: string | null;
      state: BackgroundCommandStatus | null;
      exitCode: number | null;
      elapsed: string | null;
      output: string | null;
      outputEmpty: boolean;
      fullOutputPath: string | null;
      jobs: WaitCommandJobView[];
    }
  | { kind: "diff"; path: string; lines: DiffLine[] }
  | {
      kind: "text";
      headerLabel: string;
      headerTitle: string | null;
      headerSub: string | null;
      body: string | null;
      bodyEmpty: boolean;
    }
  | {
      kind: "subagent";
      headerLabel: string;
      headerSub: string | null;
      timeout: string | null;
      prompt: string | null;
      body: string | null;
      bodyEmpty: boolean;
    }
  | { kind: "json"; body: string; result: string | null; resultEmpty: boolean }
  | {
      kind: "codemode";
      script: string;
      result: string | null;
      resultEmpty: boolean;
      fullOutputPath: string | null;
      calls: CodemodeNestedCallView[];
    }
  | {
      kind: "tool-search";
      query: string;
      loaded: string[];
      result: string | null;
      resultEmpty: boolean;
    };

export interface ToolCallView {
  icon: ToolIconName | null;
  label: string;
  summary: string;
  summaryOverflow: "start" | "end";
  summaryTitle: string | null;
  status: ToolCallStatus;
  expandedByDefault: boolean;
  diffStats: ToolDiffStats | null;
  duration: string | null;
  copyText: string;
  panel: ToolPanel;
}

export type ToolTranslator = (key: string, params?: Record<string, string | number>) => string;

const WAIT_COMMAND_REGISTRY = { icon: "hourglass", label: "Wait for background job" } as const;

const WAIT_COMMAND_CANCEL_REGISTRY = { icon: "circle-stop", label: "Stop background job" } as const;

const WAIT_COMMAND_LIST_REGISTRY = { icon: "list", label: "List background jobs" } as const;

const TOOL_REGISTRY: Record<string, { icon: ToolIconName; label: string }> = {
  read: { icon: "file-text", label: "Read file" },
  write: { icon: "file-plus", label: "Write file" },
  edit: { icon: "file-pen", label: "Edit file" },
  bash: { icon: "square-terminal", label: "Run command" },
  powershell: { icon: "square-terminal", label: "Run command" },
  [SUBAGENT_TOOL_NAME]: { icon: "bot", label: "Subagent" },
  [LEGACY_SPAWN_SUBAGENT_TOOL_NAME]: { icon: "bot", label: "Subagent" },
  [CELEBRATE_TOOL_NAME]: { icon: "party-popper", label: "Celebrate" },
  [ASK_USER_QUESTIONS_TOOL_NAME]: { icon: "message-circle-question", label: "Ask user questions" },
  [WAIT_COMMAND_TOOL_NAME]: WAIT_COMMAND_REGISTRY,
  codemode: { icon: "puzzle", label: "Codemode" },
  tool_search: { icon: "search", label: "Tool search" },
  [PI_WORK_UI_TOOL_NAME]: { icon: "layout-dashboard", label: "Visual reply" },
};

function toolRegistryEntry(
  block: Pick<ToolCallContent, "toolName" | "input">,
): { icon: ToolIconName; label: string } | null {
  if (block.toolName === WAIT_COMMAND_TOOL_NAME) {
    if (block.input?.cancel === true) return WAIT_COMMAND_CANCEL_REGISTRY;
    const jobId = block.input?.job_id;
    const readsOneJob = typeof jobId === "string" && jobId.trim() !== "";
    return readsOneJob ? WAIT_COMMAND_REGISTRY : WAIT_COMMAND_LIST_REGISTRY;
  }
  const registered = TOOL_REGISTRY[block.toolName] ?? null;
  if (registered) return registered;
  return piWorkPlatformTool(block.toolName) ? { icon: "blocks", label: "Pi Work capability" } : null;
}

function waitCommandSummary(panel: Extract<ToolPanel, { kind: "wait-command" }>, translate: ToolTranslator): string {
  if (panel.jobId !== null) return panel.jobId;
  return panel.jobs.length === 0
    ? translate("No background jobs")
    : translate("{n} background jobs", { n: panel.jobs.length });
}

function toolCallStatus(result?: ToolResultMessage): ToolCallStatus {
  if (!result || result.partial) return "running";
  return result.isError ? "error" : "success";
}

function resultBodyEmpty(result?: ToolResultMessage): boolean {
  return result?.partial ? false : isToolResultEmpty(result);
}

function expandsByDefault(toolName: string): boolean {
  const kind = classifyToolCall(toolName);
  return kind === "file-mutation";
}

function subagentNameOf(record: Record<string, unknown>): string {
  for (const key of ["subagent_name", "subagentType", "subagent_type"]) {
    const value = record[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return "";
}

function cwdNameOf(cwd?: string | null): string {
  const normalized = normalizeFilePathSlashes(cwd ?? "").replace(/\/+$/, "");
  return normalized.split("/").pop() ?? "";
}

function timeoutOf(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  if (typeof raw === "string" && raw.trim() !== "") return raw.trim();
  return null;
}

function resolveToolPath(raw: unknown, cwd?: string | null): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const value = normalizeFilePathSlashes(raw.trim());
  if (value.startsWith("/") || /^[a-zA-Z]:\//.test(value)) return value;
  return cwd ? joinFilePath(cwd, value) : value;
}

export function buildDiffLines(toolName: string, input: Record<string, unknown>): DiffLine[] {
  if (toolName === "write") {
    const content = typeof input.content === "string" ? input.content : "";
    if (content === "") return [];
    return content.split("\n").map((text) => ({ kind: "added", text: text.replace(/\r$/, "") }));
  }

  const edits = Array.isArray(input.edits) ? input.edits : [{ oldText: input.oldText, newText: input.newText }];
  const lines: DiffLine[] = [];
  for (const edit of edits) {
    if (!edit || typeof edit !== "object") continue;
    const item = edit as Record<string, unknown>;
    const oldText = typeof item.oldText === "string" ? item.oldText : "";
    const newText = typeof item.newText === "string" ? item.newText : "";
    if (oldText !== "")
      for (const text of oldText.split("\n")) lines.push({ kind: "removed", text: text.replace(/\r$/, "") });
    if (newText !== "")
      for (const text of newText.split("\n")) lines.push({ kind: "added", text: text.replace(/\r$/, "") });
  }
  return lines;
}

const SUBAGENT_PROMPT_ACTIONS: readonly string[] = ["spawn", "continue"];

const SUBAGENT_WAIT_ACTIONS: readonly string[] = ["spawn", "continue", "wait"];

function subagentPromptOf(record: Record<string, unknown>): string | null {
  const action = subagentActionOf(record);
  if (action !== null && !SUBAGENT_PROMPT_ACTIONS.includes(action)) return null;
  const prompt = typeof record.prompt === "string" ? record.prompt : "";
  return prompt.trim() === "" ? null : prompt.trimEnd();
}

function subagentTimeoutOf(record: Record<string, unknown>): string | null {
  const action = subagentActionOf(record);
  if (action !== null && !SUBAGENT_WAIT_ACTIONS.includes(action)) return null;
  const raw = record.wait_ms;
  const ms = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(ms) || ms < 0) return null;
  const seconds = ms / 1000;
  return Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
}

function subagentPanelHeader(input: Record<string, unknown>): { headerLabel: string; headerSub: string | null } {
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  const action = subagentActionOf(input);
  const name = subagentNameOf(input);
  const description = text(input.description);

  switch (action) {
    case "continue":
      return { headerLabel: description || text(input.session_id), headerSub: null };
    case "get":
      return { headerLabel: text(input.task_id) || text(input.session_id), headerSub: null };
    case "list":
      return { headerLabel: text(input.status), headerSub: null };
    case "wait":
    case "cancel":
      return { headerLabel: text(input.task_id), headerSub: null };
    case "spawn":
    default:
      return { headerLabel: name || description, headerSub: name ? description || null : null };
  }
}

function copyTextOfPanel(panel: ToolPanel): string {
  switch (panel.kind) {
    case "shell":
      return panel.command;
    case "wait-command":
      return panel.jobId === null
        ? panel.jobs.map((job) => `${job.jobId} ${job.state} ${job.elapsed} ${job.command}`).join("\n")
        : (panel.output ?? "");
    case "diff":
      return panel.lines.map((line) => `${line.kind === "added" ? "+" : "-"}${line.text}`).join("\n");
    case "text":
      return panel.body ?? "";
    case "subagent":
      return panel.body ?? "";
    case "json":
      return panel.body;
    case "codemode":
      return panel.script;
    case "tool-search":
      return panel.result ?? "";
  }
}

const HANDED_OFF_JOB_PATTERN = /handed off to background job (\S+?)\./;

function handedOffJobId(body: string | null): string | null {
  if (body === null) return null;
  return body.match(HANDED_OFF_JOB_PATTERN)?.[1] ?? null;
}

const WAIT_COMMAND_HEAD_PREFIX = "Background job ";
const WAIT_COMMAND_LIST_HEADER = "Background jobs in this session";
const WAIT_COMMAND_EMPTY_LIST = "No background jobs in this session.";
const WAIT_COMMAND_NO_NEW_OUTPUT = "(no new output)";
const WAIT_COMMAND_TRUNCATION_PATTERN =
  /\n*\(The new output was truncated to the first [\d.]+KB\. Full output: (.+?)\)\s*$/;
const WAIT_COMMAND_EXITED_PATTERN = /^exited \(code (\d+)\)$/;
const WAIT_COMMAND_LIST_ROW_PATTERN = /^- (\S+) {2}(.+?) {2}(\S+) {2}(.*)$/;

function waitCommandStateOf(raw: string): { state: BackgroundCommandStatus; exitCode: number | null } {
  const exited = raw.match(WAIT_COMMAND_EXITED_PATTERN);
  if (exited) return { state: "exited", exitCode: Number(exited[1]) };
  if (raw.startsWith("cancelled")) return { state: "cancelled", exitCode: null };
  return { state: "running", exitCode: null };
}

function waitCommandDetailsOf(result?: ToolResultMessage): WaitCommandDetails | null {
  const details = toolResultDetailsOf(result);
  if (!details) return null;
  if (typeof details.jobId !== "string" || typeof details.status !== "string") return null;
  return {
    jobId: details.jobId,
    status: details.status as WaitCommandDetails["status"],
    exitCode: typeof details.exitCode === "number" ? details.exitCode : null,
    elapsedMs: typeof details.elapsedMs === "number" ? details.elapsedMs : 0,
  };
}

function waitCommandBodyOf(text: string): { output: string | null; fullOutputPath: string | null } {
  const truncation = text.match(WAIT_COMMAND_TRUNCATION_PATTERN);
  const withoutHint = truncation ? text.slice(0, truncation.index) : text;
  const newline = withoutHint.indexOf("\n");
  const body =
    withoutHint.startsWith(WAIT_COMMAND_HEAD_PREFIX) && newline >= 0 ? withoutHint.slice(newline + 1) : withoutHint;
  const output = body.trim() === "" ? null : body.trim();
  return { output, fullOutputPath: truncation?.[1] ?? null };
}

function waitCommandJobsOf(text: string): WaitCommandJobView[] {
  const jobs: WaitCommandJobView[] = [];
  for (const line of text.split("\n")) {
    const row = line.match(WAIT_COMMAND_LIST_ROW_PATTERN);
    if (!row) continue;
    jobs.push({
      jobId: row[1],
      ...waitCommandStateOf(row[2]),
      elapsed: row[3],
      command: row[4],
    });
  }
  return jobs;
}

function waitCommandPanel(
  input: Record<string, unknown>,
  result: ToolResultMessage | undefined,
  body: string | null,
): Extract<ToolPanel, { kind: "wait-command" }> {
  const empty = {
    kind: "wait-command" as const,
    jobId: null,
    state: null,
    exitCode: null,
    elapsed: null,
    output: null,
    outputEmpty: false,
    fullOutputPath: null,
    jobs: [] as WaitCommandJobView[],
  };
  const text = body ?? "";
  const details = waitCommandDetailsOf(result);
  if (details) {
    const { output, fullOutputPath } = waitCommandBodyOf(text);
    return {
      kind: "wait-command",
      jobId: details.jobId,
      state: details.status,
      exitCode: details.exitCode,
      elapsed: formatToolDuration(details.elapsedMs),
      output,
      outputEmpty: output === null || output === WAIT_COMMAND_NO_NEW_OUTPUT,
      fullOutputPath,
      jobs: [],
    };
  }
  if (text === WAIT_COMMAND_EMPTY_LIST) return empty;
  if (text.startsWith(WAIT_COMMAND_LIST_HEADER)) return { ...empty, jobs: waitCommandJobsOf(text) };
  const jobId = typeof input.job_id === "string" && input.job_id.trim() !== "" ? input.job_id.trim() : null;
  return { ...empty, jobId, output: body, outputEmpty: resultBodyEmpty(result) };
}

function toolResultDetailsOf(result?: ToolResultMessage): Record<string, unknown> | null {
  if (!result || !result.details || typeof result.details !== "object" || Array.isArray(result.details)) return null;
  return result.details as Record<string, unknown>;
}

function formatToolCost(cost: number | null): string | null {
  if (cost === null) return null;
  return `$${String(Number(cost.toFixed(4)))}`;
}

function codemodeFullOutputPathOf(result?: ToolResultMessage): string | null {
  const raw = toolResultDetailsOf(result)?.fullOutputPath;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}

function codemodeArgsOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (raw === undefined || raw === null) return "";
  try {
    return previewPart(JSON.stringify(raw) ?? "");
  } catch {
    return "";
  }
}

function codemodeNestedStatusOf(raw: unknown, result?: ToolResultMessage): CodemodeNestedCallView["status"] {
  if (raw === "running" || raw === "ok" || raw === "error" || raw === "cancelled") return raw;
  if (result?.isError) return "error";
  if (!result || result.partial) return "running";
  return "ok";
}

function codemodeNestedCallsOf(result?: ToolResultMessage): CodemodeNestedCallView[] {
  const rawCalls = toolResultDetailsOf(result)?.calls;
  if (!Array.isArray(rawCalls)) return [];
  const calls: CodemodeNestedCallView[] = [];
  for (const entry of rawCalls) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (name === "") continue;
    const durationMs =
      typeof record.durationMs === "number" && Number.isFinite(record.durationMs) && record.durationMs >= 0
        ? record.durationMs
        : null;
    const error = typeof record.error === "string" && record.error.trim() !== "" ? record.error : null;
    const cost =
      typeof record.cost === "number" && Number.isFinite(record.cost) && record.cost >= 0 ? record.cost : null;
    calls.push({
      id: typeof record.id === "string" ? record.id : "",
      name,
      args: codemodeArgsOf(record.args),
      status: codemodeNestedStatusOf(record.status, result),
      duration: formatToolDuration(durationMs),
      error,
      cost: formatToolCost(cost),
    });
  }
  return calls;
}

function codemodePanel(
  input: Record<string, unknown>,
  result: ToolResultMessage | undefined,
  body: string | null,
): ToolPanel {
  return {
    kind: "codemode",
    script: typeof input.code === "string" ? input.code : "",
    result: body,
    resultEmpty: resultBodyEmpty(result),
    fullOutputPath: codemodeFullOutputPathOf(result),
    calls: codemodeNestedCallsOf(result),
  };
}

function toolSearchLoadedOf(result?: ToolResultMessage): string[] {
  const raw = toolResultDetailsOf(result)?.loaded;
  if (!Array.isArray(raw)) return [];
  const loaded: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const name = entry.trim();
    if (name !== "") loaded.push(name);
  }
  return loaded;
}

function toolSearchPanel(
  input: Record<string, unknown>,
  result: ToolResultMessage | undefined,
  body: string | null,
): ToolPanel {
  return {
    kind: "tool-search",
    query: typeof input.query === "string" ? input.query : "",
    loaded: toolSearchLoadedOf(result),
    result: body,
    resultEmpty: resultBodyEmpty(result),
  };
}

function panelOf(
  block: Pick<ToolCallContent, "toolName" | "input">,
  result: ToolResultMessage | undefined,
  path: string | null,
  body: string | null,
  cwd?: string | null,
): ToolPanel {
  const kind = classifyToolCall(block.toolName);
  if (kind === "shell") {
    return {
      kind: "shell",
      cwdName: cwdNameOf(cwd),
      timeout: timeoutOf(block.input?.timeout),
      command: typeof block.input?.command === "string" ? block.input.command : "",
      language: block.toolName === "powershell" ? "powershell" : "bash",
      output: body,
      outputEmpty: resultBodyEmpty(result),
      jobId: handedOffJobId(body),
    };
  }
  if (kind === "file-mutation") {
    return { kind: "diff", path: path ?? "", lines: buildDiffLines(block.toolName, block.input) };
  }
  if (block.toolName === SUBAGENT_TOOL_NAME || block.toolName === LEGACY_SPAWN_SUBAGENT_TOOL_NAME) {
    const record = (block.input ?? {}) as Record<string, unknown>;
    return {
      kind: "subagent",
      ...subagentPanelHeader(record),
      timeout: subagentTimeoutOf(record),
      prompt: subagentPromptOf(record),
      body,
      bodyEmpty: resultBodyEmpty(result),
    };
  }
  if (block.toolName === WAIT_COMMAND_TOOL_NAME) {
    return waitCommandPanel((block.input ?? {}) as Record<string, unknown>, result, body);
  }
  if (block.toolName === "codemode") {
    return codemodePanel((block.input ?? {}) as Record<string, unknown>, result, body);
  }
  if (block.toolName === "tool_search") {
    return toolSearchPanel((block.input ?? {}) as Record<string, unknown>, result, body);
  }
  if (kind === "other") {
    return {
      kind: "json",
      body: JSON.stringify(block.input ?? {}, null, 2),
      result: body,
      resultEmpty: resultBodyEmpty(result),
    };
  }
  return {
    kind: "text",
    headerLabel: path ? getFileName(path) : "",
    headerTitle: path,
    headerSub: null,
    body,
    bodyEmpty: resultBodyEmpty(result),
  };
}

export function describeToolCall(
  block: Pick<ToolCallContent, "toolName" | "input">,
  result: ToolResultMessage | undefined,
  { cwd, t }: { cwd?: string | null; t: ToolTranslator },
): ToolCallView {
  const entry = toolRegistryEntry(block);
  const labelKey =
    block.toolName === SUBAGENT_TOOL_NAME || block.toolName === LEGACY_SPAWN_SUBAGENT_TOOL_NAME
      ? subagentLabelKey(block.toolName, block.input)
      : (entry?.label ?? null);
  const path = resolveToolPath(block.input?.path, cwd);
  const status = toolCallStatus(result);
  const body = result ? extractToolResultContent(result).text : null;
  const panel = panelOf(block, result, path, body, cwd);
  const summary = path ?? (panel.kind === "wait-command" ? waitCommandSummary(panel, t) : getToolPreview(block));

  return {
    icon: entry?.icon ?? null,
    label: labelKey ? t(labelKey) : block.toolName,
    summary,
    summaryOverflow: path ? "start" : "end",
    summaryTitle: path,
    status,
    expandedByDefault: expandsByDefault(block.toolName),
    diffStats: toolCallDiffStats(block, result),
    duration: formatToolDuration(result?.durationMs),
    copyText: copyTextOfPanel(panel),
    panel,
  };
}
