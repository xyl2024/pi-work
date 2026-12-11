import { defaultDingTalkDwsRunner } from "@/lib/server/dingtalk/dws";
import { readDingTalkAuthStatus } from "@/lib/server/dingtalk/status";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";
import { truncate } from "./text";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export type DingtalkTargetKind = "person" | "group" | "conversation";

export const DINGTALK_TARGET_KINDS: readonly DingtalkTargetKind[] = ["person", "group", "conversation"];

export interface DingtalkPersonCandidate {
  userId: string;
  openDingTalkId: string | null;
  name: string;
}

export interface DingtalkGroupCandidate {
  openConversationId: string;
  name: string;
}

export interface DingtalkConversationMember {
  name: string;
  openDingTalkId: string | null;
  userId: string | null;
}

export interface DingtalkConversationDetails {
  openConversationId: string;
  name: string | null;
  type: string | null;
  memberCount: number | null;
  members: DingtalkConversationMember[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface DingtalkDwsFailure {
  argv: string[];
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export type DingtalkActionErrorCode =
  | "validation"
  | "dws_not_installed"
  | "dingtalk_not_signed_in"
  | "dws_failed"
  | "dws_unparsable"
  | "target_not_found"
  | "target_ambiguous";

export interface DingtalkFailureDetails {
  error?: DingtalkActionErrorCode;
  errorMessage?: string;
  dws?: DingtalkDwsFailure;
}

export interface DingtalkTargetDetails extends DingtalkFailureDetails {
  capability: "find_dingtalk_target";
  target: DingtalkTargetKind | null;
  query: string;
  people: DingtalkPersonCandidate[];
  groups: DingtalkGroupCandidate[];
  conversation: DingtalkConversationDetails | null;
}

export interface DingtalkTextResult<Details> {
  content: { type: "text"; text: string }[];
  details: Details;
}

export interface DingtalkActionDeps {
  runDws: (argv: readonly string[], input?: string) => Promise<DingTalkDwsOutput>;
}

export const dingtalkActionDeps: DingtalkActionDeps = {
  runDws: (argv, input) => defaultDingTalkDwsRunner.run(argv, { input }),
};

export const DINGTALK_SHARED_GUIDELINES: readonly string[] = [
  "Do DingTalk work only through the DingTalk platform capabilities; never build `dws` commands in bash — the capabilities own the CLI contract, and the bash sandbox cannot refresh the dws token.",
  "Creating groups, removing members, DING reminders and AI cards are not supported in this release: say so plainly instead of trying a command.",
  "When a lookup returns more than one candidate, list them with their ids and let the user choose; never pick one yourself and never invent an id.",
  "If this session's tool set does not include the DingTalk capabilities, say that this session has no DingTalk ability instead of making a result up.",
  "A DingTalk capability that reports the user is not signed in means the user has to sign in on the DingTalk connections main view; relay that instead of retrying with other arguments.",
];

export const FIND_DINGTALK_TARGET_GUIDELINES: readonly string[] = [...DINGTALK_SHARED_GUIDELINES];

export function findDingtalkPersonArgv(query: string): readonly string[] {
  return ["contact", "user", "search", "--query", query, "-f", "json"];
}

export function findDingtalkGroupArgv(query: string, limit: number): readonly string[] {
  return ["chat", "search", "--query", query, "--limit", String(limit), "-f", "json"];
}

export function dingtalkConversationInfoArgv(conversationId: string): readonly string[] {
  return ["chat", "conversation-info", "--conversation-id", conversationId, "-f", "json"];
}

export function dingtalkGroupMembersArgv(conversationId: string, cursor: string): readonly string[] {
  const base = ["chat", "group", "members", "--id", conversationId];
  return cursor ? [...base, "--cursor", cursor, "-f", "json"] : [...base, "-f", "json"];
}

export interface FindDingtalkTargetParams {
  target?: string;
  query?: string;
  limit?: number;
  cursor?: string;
}

type TextResult<T> = DingtalkTextResult<T>;

export type DingtalkJsonRun =
  | { kind: "payload"; payload: unknown }
  | { kind: "failure"; code: DingtalkActionErrorCode; message: string; dws?: DingtalkDwsFailure };

type DingtalkJsonFailure = Extract<DingtalkJsonRun, { kind: "failure" }>;

export type ConversationLookup<T extends DingtalkFailureDetails> =
  | { kind: "id"; id: string; group: DingtalkGroupCandidate | null }
  | { kind: "groups"; groups: DingtalkGroupCandidate[] }
  | { kind: "none" }
  | { kind: "done"; result: TextResult<T> };

export function dingtalkResult<T>(text: string, details: T): TextResult<T> {
  return { content: [{ type: "text", text: truncate(text) }], details };
}

export function dingtalkFailure<T extends DingtalkFailureDetails>(
  details: T,
  code: DingtalkActionErrorCode,
  message: string,
  dws?: DingtalkDwsFailure,
): TextResult<T> {
  return dingtalkResult(`Error [${code}]: ${message}`, {
    ...details,
    error: code,
    errorMessage: message,
    ...(dws === undefined ? {} : { dws }),
  });
}

export function clampDingtalkLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
}

function isTargetKind(value: string | undefined): value is DingtalkTargetKind {
  return value !== undefined && (DINGTALK_TARGET_KINDS as readonly string[]).includes(value);
}

export function isOpenConversationId(value: string): boolean {
  return /^cid[0-9A-Za-z+/=_-]+$/.test(value);
}

function parseJson(stdout: string): unknown {
  const trimmed = stdout.trim();
  if (trimmed === "") return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function commandLine(argv: readonly string[]): string {
  return `dws ${argv.join(" ")}`;
}

function dwsFailure(argv: readonly string[], output: DingTalkDwsOutput): DingtalkDwsFailure {
  return { argv: [...argv], exitCode: output.exitCode, stdout: output.stdout, stderr: output.stderr };
}

function outputFailure(argv: readonly string[], output: DingTalkDwsOutput): DingtalkJsonFailure {
  const code = output.exitCode === null ? "unknown" : String(output.exitCode);
  const stdout = output.stdout.trim();
  const stderr = output.stderr.trim();
  const message = [
    `dws exited with ${code} for \`${commandLine(argv)}\`.`,
    `stdout: ${stdout === "" ? "(empty)" : stdout}`,
    `stderr: ${stderr === "" ? "(empty)" : stderr}`,
  ].join("\n");
  return { kind: "failure", code: "dws_failed", message, dws: dwsFailure(argv, output) };
}

function unparsableFailure(argv: readonly string[], output: DingTalkDwsOutput): DingtalkJsonFailure {
  const stdout = output.stdout.trim();
  const message = [
    `dws exited with 0 for \`${commandLine(argv)}\` but its \`-f json\` output is not JSON.`,
    `stdout: ${stdout === "" ? "(empty)" : stdout}`,
    `stderr: ${output.stderr.trim() === "" ? "(empty)" : output.stderr.trim()}`,
  ].join("\n");
  return { kind: "failure", code: "dws_unparsable", message, dws: dwsFailure(argv, output) };
}

export const DINGTALK_DWS_NOT_INSTALLED_MESSAGE =
  "dws is not installed on this machine, so DingTalk capabilities cannot run. Install dws first; the DingTalk connections main view has the install command.";

export async function runDingtalkJson(argv: readonly string[], deps: DingtalkActionDeps): Promise<DingtalkJsonRun> {
  const output = await deps.runDws(argv);
  if (output.notFound) {
    return { kind: "failure", code: "dws_not_installed", message: DINGTALK_DWS_NOT_INSTALLED_MESSAGE };
  }
  if (output.exitCode !== 0) return outputFailure(argv, output);
  const payload = parseJson(output.stdout);
  if (payload === null) return unparsableFailure(argv, output);
  return { kind: "payload", payload };
}

export type DingtalkSignInGate = { ok: true } | { ok: false; code: DingtalkActionErrorCode; message: string };

export async function dingtalkSignInGate(deps: DingtalkActionDeps): Promise<DingtalkSignInGate> {
  const auth = await readDingTalkAuthStatus({ run: (argv) => deps.runDws(argv) });
  if (auth.phase === "not-installed") {
    return { ok: false, code: "dws_not_installed", message: DINGTALK_DWS_NOT_INSTALLED_MESSAGE };
  }
  if (auth.phase === "unreadable") {
    return {
      ok: false,
      code: "dws_failed",
      message: `dws could not report its login state: ${auth.detail ?? "no output"}. Open the DingTalk connections main view in Pi Work to check the connection.`,
    };
  }
  if (auth.phase !== "signed-in") {
    return {
      ok: false,
      code: "dingtalk_not_signed_in",
      message:
        "DingTalk is not signed in. Sign in on the DingTalk connections main view in Pi Work, then call this capability again.",
    };
  }
  return { ok: true };
}

export function failedRun<T extends DingtalkFailureDetails>(
  details: T,
  run: Extract<DingtalkJsonRun, { kind: "failure" }>,
): TextResult<T> {
  return dingtalkFailure(details, run.code, run.message, run.dws);
}

export function sourceRows(value: unknown, keys: readonly string[]): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];
  for (const key of keys) {
    const child = value[key];
    if (Array.isArray(child)) return child;
    if (isRecord(child)) {
      const nested = sourceRows(child, keys);
      if (nested.length > 0) return nested;
    }
  }
  return [];
}

export function firstText(row: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") return trimmed;
    }
    if (typeof value === "number") return String(value);
  }
  return null;
}

export function firstNumber(row: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const parsed = Number.parseInt(value, 10);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return null;
}

export function rowOf(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

export function extractPeople(payload: unknown): DingtalkPersonCandidate[] {
  const rows = sourceRows(payload, ["result", "items", "users", "list"]);
  const people: DingtalkPersonCandidate[] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    const row = rowOf(entry);
    if (!row) continue;
    const userId = firstText(row, ["userId", "orgUserId"]);
    const openDingTalkId = firstText(row, ["openDingTalkId", "openDingtalkId"]);
    if (!userId && !openDingTalkId) continue;
    const identity = userId ?? openDingTalkId ?? "";
    if (seen.has(identity)) continue;
    seen.add(identity);
    people.push({
      userId: userId ?? "",
      openDingTalkId,
      name:
        firstText(row, ["name", "nick", "showName", "flowerName", "staffName", "userName", "author", "title"]) ?? "",
    });
  }
  return people;
}

export function extractGroups(payload: unknown): DingtalkGroupCandidate[] {
  const rows = sourceRows(payload, ["result", "groups", "items", "list"]);
  const groups: DingtalkGroupCandidate[] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    const row = rowOf(entry);
    if (!row) continue;
    const id = firstText(row, ["openConversationId", "openconversationId", "id"]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    groups.push({ openConversationId: id, name: firstText(row, ["title", "name", "conversationName"]) ?? "" });
  }
  return groups;
}

function conversationRow(payload: unknown): Record<string, unknown> {
  const row = rowOf(payload);
  if (!row) return {};
  const inner = rowOf(row.result);
  return inner ?? row;
}

export function extractConversation(payload: unknown, conversationId: string): DingtalkConversationDetails {
  const row = conversationRow(payload);
  return {
    openConversationId: conversationId,
    name: firstText(row, ["title", "conversationName", "name"]),
    type: firstText(row, ["conversationType", "type"]),
    memberCount: firstNumber(row, ["memberCount", "member_count", "userCount", "memberNum"]),
    members: [],
    hasMore: false,
    nextCursor: null,
  };
}

export function extractMembers(payload: unknown): {
  members: DingtalkConversationMember[];
  hasMore: boolean;
  nextCursor: string | null;
} {
  const outer = rowOf(payload) ?? {};
  const inner = rowOf(outer.result) ?? outer;
  const rows = sourceRows(inner, ["list", "members", "items"]);
  const members: DingtalkConversationMember[] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    const row = rowOf(entry);
    if (!row) continue;
    const openDingTalkId = firstText(row, ["openDingtalkId", "openDingTalkId", "memberDingtalkId", "openId"]);
    const userId = firstText(row, ["userId", "orgUserId"]);
    const name = firstText(row, ["memberEmpName", "empName", "nick", "name"]) ?? "";
    const identity = openDingTalkId ?? userId ?? name;
    if (identity === "" || seen.has(identity)) continue;
    seen.add(identity);
    members.push({ name, openDingTalkId, userId });
  }
  return {
    members,
    hasMore: inner.hasMore === true,
    nextCursor: firstText(inner, ["nextCursor", "cursor"]),
  };
}

function personFacts(person: DingtalkPersonCandidate): string {
  const parts = [`name=${person.name || "(no name)"}`];
  if (person.userId) parts.push(`userId=${person.userId}`);
  if (person.openDingTalkId) parts.push(`openDingTalkId=${person.openDingTalkId}`);
  return parts.join(" ");
}

function groupFacts(group: DingtalkGroupCandidate): string {
  return `name=${group.name || "(no name)"} openConversationId=${group.openConversationId}`;
}

function personLine(person: DingtalkPersonCandidate, index: number): string {
  return `${index + 1}. ${personFacts(person)}`;
}

function groupLine(group: DingtalkGroupCandidate, index: number): string {
  return `${index + 1}. ${groupFacts(group)}`;
}

function candidatesHint(count: number): string {
  return count > 1
    ? "More than one candidate matches: show every candidate with its id to the user and let them choose; never pick one yourself."
    : "";
}

function peopleText(query: string, people: DingtalkPersonCandidate[]): string {
  if (people.length === 0) return `No DingTalk contact matches "${query}".`;
  const lines = [`DingTalk contacts matching "${query}" (${people.length}):`, ...people.map(personLine)];
  const hint = candidatesHint(people.length);
  if (hint) lines.push(hint);
  return lines.join("\n");
}

export function groupsText(query: string, groups: DingtalkGroupCandidate[]): string {
  if (groups.length === 0) return `No DingTalk group matches "${query}".`;
  const lines = [`DingTalk groups matching "${query}" (${groups.length}):`, ...groups.map(groupLine)];
  const hint = candidatesHint(groups.length);
  if (hint) lines.push(hint);
  return lines.join("\n");
}

function memberLine(member: DingtalkConversationMember, index: number): string {
  const parts = [`name=${member.name || "(no name)"}`];
  if (member.openDingTalkId) parts.push(`openDingTalkId=${member.openDingTalkId}`);
  if (member.userId) parts.push(`userId=${member.userId}`);
  return `${index + 1}. ${parts.join(" ")}`;
}

export function conversationText(conversation: DingtalkConversationDetails): string {
  const count = conversation.memberCount === null ? "unknown" : String(conversation.memberCount);
  const lines = [
    `DingTalk conversation ${conversation.openConversationId}`,
    `name: ${conversation.name ?? "(no name)"}`,
    `type: ${conversation.type ?? "unknown"}`,
    `members: ${count} in total, ${conversation.members.length} listed`,
    ...conversation.members.map(memberLine),
  ];
  if (conversation.hasMore && conversation.nextCursor) {
    lines.push(`More members: call again with cursor="${conversation.nextCursor}" to read the next page.`);
  }
  return lines.join("\n");
}

async function findPeople(
  details: DingtalkTargetDetails,
  query: string,
  limit: number,
  deps: DingtalkActionDeps,
): Promise<TextResult<DingtalkTargetDetails>> {
  const run = await runDingtalkJson(findDingtalkPersonArgv(query), deps);
  if (run.kind === "failure") return failedRun(details, run);
  const people = extractPeople(run.payload).slice(0, limit);
  return dingtalkResult(peopleText(query, people), { ...details, people });
}

async function findGroups(
  details: DingtalkTargetDetails,
  query: string,
  limit: number,
  deps: DingtalkActionDeps,
): Promise<TextResult<DingtalkTargetDetails>> {
  const run = await runDingtalkJson(findDingtalkGroupArgv(query, limit), deps);
  if (run.kind === "failure") return failedRun(details, run);
  const groups = extractGroups(run.payload).slice(0, limit);
  return dingtalkResult(groupsText(query, groups), { ...details, groups });
}

export async function lookupDingtalkConversation<T extends DingtalkFailureDetails>(
  details: T,
  query: string,
  limit: number,
  deps: DingtalkActionDeps,
): Promise<ConversationLookup<T>> {
  if (isOpenConversationId(query)) return { kind: "id", id: query, group: null };
  const run = await runDingtalkJson(findDingtalkGroupArgv(query, limit), deps);
  if (run.kind === "failure") return { kind: "done", result: failedRun(details, run) };
  const groups = extractGroups(run.payload).slice(0, limit);
  if (groups.length === 0) return { kind: "none" };
  if (groups.length > 1) return { kind: "groups", groups };
  return { kind: "id", id: groups[0].openConversationId, group: groups[0] };
}

async function describeConversation(
  details: DingtalkTargetDetails,
  query: string,
  limit: number,
  cursor: string,
  deps: DingtalkActionDeps,
): Promise<TextResult<DingtalkTargetDetails>> {
  const lookup = await lookupDingtalkConversation(details, query, limit, deps);
  if (lookup.kind === "done") return lookup.result;
  if (lookup.kind === "none") {
    return dingtalkResult(groupsText(query, []), { ...details, groups: [] });
  }
  if (lookup.kind === "groups") {
    return dingtalkResult(groupsText(query, lookup.groups), { ...details, groups: lookup.groups });
  }

  const id = lookup.id;
  const infoRun = await runDingtalkJson(dingtalkConversationInfoArgv(id), deps);
  if (infoRun.kind === "failure") return failedRun(details, infoRun);
  const membersRun = await runDingtalkJson(dingtalkGroupMembersArgv(id, cursor), deps);
  if (membersRun.kind === "failure") return failedRun(details, membersRun);

  const profile = extractConversation(infoRun.payload, id);
  const members = extractMembers(membersRun.payload);
  const conversation: DingtalkConversationDetails = {
    ...profile,
    members: members.members.slice(0, limit),
    hasMore: members.hasMore,
    nextCursor: members.nextCursor,
  };
  return dingtalkResult(conversationText(conversation), { ...details, conversation });
}

export async function findDingtalkTarget(
  params: FindDingtalkTargetParams,
  deps: DingtalkActionDeps = dingtalkActionDeps,
): Promise<TextResult<DingtalkTargetDetails>> {
  const target = params.target;
  const query = (params.query ?? "").trim();
  const limit = clampDingtalkLimit(params.limit);
  const cursor = (params.cursor ?? "").trim();
  const details: DingtalkTargetDetails = {
    capability: "find_dingtalk_target",
    target: isTargetKind(target) ? target : null,
    query,
    people: [],
    groups: [],
    conversation: null,
  };

  if (!isTargetKind(target)) {
    return dingtalkFailure(details, "validation", `target must be one of ${DINGTALK_TARGET_KINDS.join(", ")}.`);
  }
  if (query === "") {
    return dingtalkFailure(
      details,
      "validation",
      "query is required: give the name to look up, or one conversation id.",
    );
  }

  const gate = await dingtalkSignInGate(deps);
  if (!gate.ok) return dingtalkFailure(details, gate.code, gate.message);

  if (target === "person") return await findPeople(details, query, limit, deps);
  if (target === "group") return await findGroups(details, query, limit, deps);
  return await describeConversation(details, query, limit, cursor, deps);
}

export const MAX_DINGTALK_TEXT = 50_000;

export type DingtalkSendTarget = "person" | "group";

export const DINGTALK_SEND_TARGETS: readonly DingtalkSendTarget[] = ["person", "group"];

export interface DingtalkSentTarget {
  kind: DingtalkSendTarget;
  name: string | null;
  id: string;
  idKind: "userId" | "openDingTalkId" | "openConversationId";
}

export interface DingtalkSendReceipt {
  conversationId: string | null;
  messageId: string | null;
  taskId: string | null;
}

export interface DingtalkSendDetails extends DingtalkFailureDetails {
  capability: "send_dingtalk_message";
  target: DingtalkSendTarget | null;
  recipient: string;
  markdown: boolean;
  sent: boolean;
  to: DingtalkSentTarget | null;
  receipt: DingtalkSendReceipt;
  people: DingtalkPersonCandidate[];
  groups: DingtalkGroupCandidate[];
}

export interface SendDingtalkMessageParams {
  target?: string;
  recipient?: string;
  text?: string;
  markdown?: boolean;
}

export const SEND_DINGTALK_MESSAGE_GUIDELINES: readonly string[] = [
  ...DINGTALK_SHARED_GUIDELINES,
  "Repeat the recipient and the body back to the user once before sending a DingTalk message, and send only the message they asked for: this opens a real conversation with a real person and cannot be unsent.",
  "A DingTalk send whose receipt carries no message id may still have been delivered: report the ids dws returned instead of sending the same text again or re-targeting it.",
  "When a DingTalk send finds nobody or no group under that name, say that DingTalk has no such target; never describe it as handled or sent.",
];

const SEND_COMMAND_HEAD = ["chat", "+messages-send", "--as", "user"] as const;
const SEND_COMMAND_TAIL = ["--body-stdin", "--yes", "-f", "json"] as const;
const OPEN_DINGTALK_ID_PATTERN = /^D[A-Za-z0-9+/=_-]{8,}$/;
const USER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@+-]+$/;

export function isOpenDingTalkId(value: string): boolean {
  return OPEN_DINGTALK_ID_PATTERN.test(value);
}

function looksLikeUserId(value: string): boolean {
  return !isOpenConversationId(value) && USER_ID_PATTERN.test(value);
}

function sendBodyFlags(markdown: boolean): readonly string[] {
  return markdown ? ["--markdown", "-"] : ["--text", "-"];
}

function sendTargetFlags(to: DingtalkSentTarget): readonly string[] {
  if (to.idKind === "openConversationId") return ["--chat-id", to.id];
  if (to.idKind === "openDingTalkId") return ["--open-dingtalk-id", to.id];
  return ["--user", to.id];
}

export function sendDingtalkMessageArgv(to: DingtalkSentTarget, markdown: boolean): readonly string[] {
  return [...SEND_COMMAND_HEAD, ...sendTargetFlags(to), ...sendBodyFlags(markdown), ...SEND_COMMAND_TAIL];
}

const MESSAGE_ID_KEYS = ["openMessageId", "messageId", "msgId"] as const;
const TASK_ID_KEYS = ["openTaskId", "taskId"] as const;
const CONVERSATION_ID_KEYS = ["openConversationId", "conversationId", "openCid"] as const;

function deepText(value: unknown, keys: readonly string[], depth = 0): string | null {
  const row = rowOf(value);
  if (!row || depth > 3) return null;
  const direct = firstText(row, keys);
  if (direct !== null) return direct;
  for (const child of Object.values(row)) {
    const nested = deepText(child, keys, depth + 1);
    if (nested !== null) return nested;
  }
  return null;
}

export function readSendReceipt(payload: unknown, to: DingtalkSentTarget): DingtalkSendReceipt {
  return {
    conversationId: deepText(payload, CONVERSATION_ID_KEYS) ?? (to.idKind === "openConversationId" ? to.id : null),
    messageId: deepText(payload, MESSAGE_ID_KEYS),
    taskId: deepText(payload, TASK_ID_KEYS),
  };
}

type RecipientLookup =
  | { kind: "resolved"; to: DingtalkSentTarget }
  | { kind: "candidates"; people: DingtalkPersonCandidate[]; groups: DingtalkGroupCandidate[] }
  | { kind: "missing" }
  | { kind: "failed"; result: TextResult<DingtalkSendDetails> };

function resolved(to: DingtalkSentTarget): RecipientLookup {
  return { kind: "resolved", to };
}

function groupTarget(group: DingtalkGroupCandidate): DingtalkSentTarget {
  return { kind: "group", name: group.name || null, id: group.openConversationId, idKind: "openConversationId" };
}

function personTarget(person: DingtalkPersonCandidate): DingtalkSentTarget {
  const name = person.name || null;
  if (person.openDingTalkId) {
    return { kind: "person", name, id: person.openDingTalkId, idKind: "openDingTalkId" };
  }
  return { kind: "person", name, id: person.userId, idKind: "userId" };
}

async function resolveGroupRecipient(
  details: DingtalkSendDetails,
  recipient: string,
  deps: DingtalkActionDeps,
): Promise<RecipientLookup> {
  if (isOpenConversationId(recipient)) {
    return resolved({ kind: "group", name: null, id: recipient, idKind: "openConversationId" });
  }
  const lookup = await lookupDingtalkConversation(details, recipient, DEFAULT_LIMIT, deps);
  if (lookup.kind === "done") return { kind: "failed", result: lookup.result };
  if (lookup.kind === "none") return { kind: "missing" };
  if (lookup.kind === "groups") return { kind: "candidates", people: [], groups: lookup.groups };
  if (lookup.group === null) {
    return resolved({ kind: "group", name: null, id: lookup.id, idKind: "openConversationId" });
  }
  return resolved(groupTarget(lookup.group));
}

async function resolvePersonRecipient(
  details: DingtalkSendDetails,
  recipient: string,
  deps: DingtalkActionDeps,
): Promise<RecipientLookup> {
  if (isOpenDingTalkId(recipient)) {
    return resolved({ kind: "person", name: null, id: recipient, idKind: "openDingTalkId" });
  }
  const run = await runDingtalkJson(findDingtalkPersonArgv(recipient), deps);
  if (run.kind === "failure") return { kind: "failed", result: failedRun(details, run) };
  const people = extractPeople(run.payload).slice(0, DEFAULT_LIMIT);
  const exact = people.find((person) => person.userId === recipient || person.openDingTalkId === recipient);
  if (exact) return resolved(personTarget(exact));
  if (people.length === 1) return resolved(personTarget(people[0]));
  if (people.length === 0) {
    return looksLikeUserId(recipient)
      ? resolved({ kind: "person", name: null, id: recipient, idKind: "userId" })
      : { kind: "missing" };
  }
  return { kind: "candidates", people, groups: [] };
}

function sendTargetText(to: DingtalkSentTarget): string {
  const label = to.kind === "group" ? "group" : "person";
  const name = to.name ? ` "${to.name}"` : "";
  return `${label}${name} (${to.idKind}=${to.id})`;
}

function candidateLines(people: DingtalkPersonCandidate[], groups: DingtalkGroupCandidate[]): string[] {
  return [...people.map(personFacts), ...groups.map(groupFacts)].map((facts, index) => `${index + 1}. ${facts}`);
}

function ambiguityText(
  target: DingtalkSendTarget,
  recipient: string,
  people: DingtalkPersonCandidate[],
  groups: DingtalkGroupCandidate[],
): string {
  const noun = target === "group" ? "group" : "person";
  return [
    `More than one DingTalk ${noun} matches "${recipient}":`,
    ...candidateLines(people, groups),
    "Nothing was sent. Show these candidates to the user, let them choose one, then call this capability again with that id.",
  ].join("\n");
}

function notFoundText(target: DingtalkSendTarget, recipient: string): string {
  const noun = target === "group" ? "group" : "person";
  return `No DingTalk ${noun} matches "${recipient}". Nothing was sent; ask the user for another name or for the exact id.`;
}

function sentText(markdown: boolean, to: DingtalkSentTarget, receipt: DingtalkSendReceipt): string {
  const lines = [`Sent a DingTalk ${markdown ? "Markdown" : "plain text"} message to ${sendTargetText(to)}.`];
  lines.push(`conversation: ${receipt.conversationId ?? "(dws did not report one)"}`);
  lines.push(`message id: ${receipt.messageId ?? "(dws reported no message id yet)"}`);
  if (receipt.taskId) lines.push(`send task id: ${receipt.taskId}`);
  return lines.join("\n");
}

export async function sendDingtalkMessage(
  params: SendDingtalkMessageParams,
  deps: DingtalkActionDeps = dingtalkActionDeps,
): Promise<TextResult<DingtalkSendDetails>> {
  const target = params.target;
  const recipient = (params.recipient ?? "").trim();
  const text = params.text ?? "";
  const markdown = params.markdown !== false;
  const details: DingtalkSendDetails = {
    capability: "send_dingtalk_message",
    target: isSendTarget(target) ? target : null,
    recipient,
    markdown,
    sent: false,
    to: null,
    receipt: { conversationId: null, messageId: null, taskId: null },
    people: [],
    groups: [],
  };

  if (!isSendTarget(target)) {
    return dingtalkFailure(details, "validation", `target must be one of ${DINGTALK_SEND_TARGETS.join(", ")}.`);
  }
  if (recipient === "") {
    return dingtalkFailure(
      details,
      "validation",
      "recipient is required: give a person or group name, or a stable id.",
    );
  }
  if (text.trim() === "") {
    return dingtalkFailure(details, "validation", "text is required: give the message body to send.");
  }

  const gate = await dingtalkSignInGate(deps);
  if (!gate.ok) return dingtalkFailure(details, gate.code, gate.message);

  const lookup =
    target === "group"
      ? await resolveGroupRecipient(details, recipient, deps)
      : await resolvePersonRecipient(details, recipient, deps);
  if (lookup.kind === "failed") return lookup.result;
  if (lookup.kind === "missing") {
    return dingtalkFailure(details, "target_not_found", notFoundText(target, recipient));
  }
  if (lookup.kind === "candidates") {
    return dingtalkResult(ambiguityText(target, recipient, lookup.people, lookup.groups), {
      ...details,
      people: lookup.people,
      groups: lookup.groups,
      error: "target_ambiguous",
      errorMessage: "nothing was sent",
    });
  }

  const to = lookup.to;
  const argv = sendDingtalkMessageArgv(to, markdown);
  const output = await deps.runDws(argv, text);
  if (output.notFound) {
    return dingtalkFailure({ ...details, to }, "dws_not_installed", DINGTALK_DWS_NOT_INSTALLED_MESSAGE);
  }
  if (output.exitCode !== 0) return failedRun({ ...details, to }, outputFailure(argv, output));

  const payload = parseJson(output.stdout);
  const receipt = readSendReceipt(payload, to);
  const sent = { ...details, to, sent: true, receipt };
  const lines = [sentText(markdown, to, receipt)];
  if (payload === null) {
    const raw = output.stdout.trim();
    lines.push(`dws exited 0 but its \`-f json\` output is not JSON: ${raw === "" ? "(empty)" : raw}`);
  }
  return dingtalkResult(lines.join("\n"), sent);
}

function isSendTarget(value: string | undefined): value is DingtalkSendTarget {
  return value !== undefined && (DINGTALK_SEND_TARGETS as readonly string[]).includes(value);
}
