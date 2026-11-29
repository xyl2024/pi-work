import { Type } from "typebox";
import { defineTool, type ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { listAllSessionsHeaderOnly, readSessionDetails } from "@/lib/server/session-reader";
import { getRpcSession, listRunningRpcSessions } from "@/lib/server/session-registry";
import { schedulerCapability, type SchedulerCapability } from "@/lib/server/scheduler/capability";
import { SchedulerCapabilityError } from "@/lib/server/scheduler/errors";
import { formatMoment } from "@/lib/server/scheduler/proposals";
import { describeCron, cronNextRuns } from "@/lib/shared/cron-human";
import type { ProposalKind, ProposalPayloads } from "@/lib/server/scheduler/proposals";
import type { ScheduledTask } from "@/lib/server/scheduler/store";
import type { AgentMessage, AssistantMessage, SessionContext } from "@/lib/shared/types";
import {
  getScheduledTask,
  getScheduledTaskOptions,
  listScheduledTasks,
  listTaskRuns,
  type GetScheduledTaskDetails,
  type GetScheduledTaskOptionsDetails,
  type ListScheduledTasksDetails,
  type ListTaskRunsDetails,
} from "./scheduled-task-actions";
import {
  channelActionDeps,
  listChannelSummaries,
  sendWechatMessage,
  MAX_WECHAT_TEXT,
  WECHAT_USER_SUFFIX,
  type ChannelActionDeps,
  type ListChannelsDetails,
  type SendWechatMessageDetails,
} from "./channel-actions";
import { truncate } from "./text";

export const PI_WORK_CALL_TOOL = "pi_work_call";

export type PiWorkCallAction =
  | "list_recent_sessions"
  | "list_active_sessions"
  | "get_session_info"
  | "list_scheduled_tasks"
  | "get_scheduled_task"
  | "list_task_runs"
  | "get_scheduled_task_options"
  | "propose_scheduled_task_change"
  | "commit_scheduled_task_change"
  | "list_channels"
  | "send_wechat_message";

function messageText(msg: AgentMessage): string {
  const content = (msg as { content: unknown }).content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    const parts = content
      .filter((block) => typeof block === "object" && block !== null && (block as { type?: string }).type === "text")
      .map((block) => (block as { text?: unknown }).text)
      .filter((t): t is string => typeof t === "string");
    return parts.join("\n").trim();
  }
  return "";
}

interface RecentSessionSummary {
  id: string;
  name: string;
  firstUserMessage: string;
}

interface ListRecentSessionsDetails {
  action: "list_recent_sessions";
  sessions: RecentSessionSummary[];
  limit: number;
  count: number;
}

async function listRecentSessions(limit = 10) {
  const normalizedLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);
  const sessions = (await listAllSessionsHeaderOnly()).slice(0, normalizedLimit).map((session) => ({
    id: session.id,
    name: session.name ?? "",
    firstUserMessage: truncate(session.firstMessage ?? ""),
  }));
  const details: ListRecentSessionsDetails = { action: "list_recent_sessions", sessions, limit: normalizedLimit, count: sessions.length };
  const text = sessions.length === 0
    ? "No sessions found."
    : `Recent sessions (${sessions.length}):\n${sessions.map((s, i) => `${i + 1}. id=${s.id}\n   name=${s.name || "(unnamed)"}\n   firstUserMessage=${s.firstUserMessage || "(none)"}`).join("\n")}`;
  return { content: [{ type: "text" as const, text }], details };
}

interface ListActiveSessionsDetails {
  action: "list_active_sessions";
  sessionIds: string[];
  running: string[];
  count: number;
}

function listActiveSessions() {
  const entries = listRunningRpcSessions();
  const sessionIds = entries.map((e) => e.id);
  const running = entries.filter((e) => e.running).map((e) => e.id);
  const count = sessionIds.length;

  const lines = entries.map((e) => `- ${e.id}${e.running ? " (running)" : ""}`);
  const text =
    count === 0
      ? "No sessions are currently loaded in memory."
      : `Active sessions in memory (${count})${running.length ? `, ${running.length} running` : ""}:\n${lines.join("\n")}`;

  return { content: [{ type: "text" as const, text }], details: { action: "list_active_sessions", sessionIds, running, count } satisfies ListActiveSessionsDetails };
}

interface CompactionInfo {
  count: number;
  lastTokensBefore: number | null;
  lastSummary: string | null;
}

interface GetSessionInfoDetails {
  action: "get_session_info";
  sessionId: string;
  sessionName: string;
  cwd: string;
  created: string | null;
  modified: string | null;
  messageCount: number;
  model: { provider: string; modelId: string } | null;
  thinkingLevel: string;
  firstUserMessage: string;
  lastAssistantMessage: string;
  lastAssistantStatus: { stopReason: string | null; error: string | null };
  totalUsage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cost: number;
  };
  compaction: CompactionInfo;
  parentSessionId: string | undefined;
  alive: boolean;
  running: boolean;
  error?: string;
}

function sessionInfoPayload(
  sessionId: string,
  details: Awaited<ReturnType<typeof readSessionDetails>>,
): GetSessionInfoDetails {
  const wrapper = getRpcSession(sessionId);
  const alive = wrapper?.isAlive() ?? false;
  const running = wrapper?.isRunning() ?? false;
  const info = details?.info ?? null;
  const context: SessionContext =
    details?.context ?? {
      messages: [] as AgentMessage[],
      entryIds: [],
      entryTimestamps: [],
      thinkingLevel: "off",
      model: null,
      compactionPoints: [],
    };

  const messages = context.messages ?? [];
  const firstUser = messages.find((m) => m.role === "user");
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant") as AssistantMessage | undefined;

  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cost = 0;
  for (const msg of messages) {
    if (msg.role !== "assistant") continue;
    const u = (msg as AssistantMessage).usage;
    if (!u) continue;
    input += u.input ?? 0;
    output += u.output ?? 0;
    cacheRead += u.cacheRead ?? 0;
    cacheWrite += u.cacheWrite ?? 0;
    cost += u.cost?.total ?? 0;
  }

  const points = context.compactionPoints ?? [];
  const lastPoint = points[points.length - 1];

  return {
    action: "get_session_info",
    sessionId,
    sessionName: info?.name ?? "",
    cwd: info?.cwd ?? "",
    created: info?.created ?? null,
    modified: info?.modified ?? null,
    messageCount: info?.messageCount ?? messages.length,
    model: context.model ?? null,
    thinkingLevel: context.thinkingLevel ?? "off",
    firstUserMessage: firstUser ? truncate(messageText(firstUser)) : "",
    lastAssistantMessage: lastAssistant ? truncate(messageText(lastAssistant)) : "",
    lastAssistantStatus: {
      stopReason: lastAssistant?.stopReason ?? null,
      error: lastAssistant?.errorMessage ?? null,
    },
    totalUsage: {
      inputTokens: input,
      outputTokens: output,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      cost,
    },
    compaction: {
      count: points.length,
      lastTokensBefore: lastPoint?.tokensBefore ?? null,
      lastSummary: lastPoint ? truncate(lastPoint.summary) : null,
    },
    parentSessionId: info?.parentSessionId,
    alive,
    running,
  };
}

function sessionInfoText(d: GetSessionInfoDetails): string {
  const model = d.model ? `${d.model.provider}/${d.model.modelId}` : "unknown";
  const status = d.lastAssistantStatus.error
    ? `error: ${d.lastAssistantStatus.error}`
    : d.lastAssistantStatus.stopReason ?? "n/a";

  const lines: string[] = [
    `sessionId: ${d.sessionId}`,
    `sessionName: ${d.sessionName || "(unnamed)"}`,
    `cwd: ${d.cwd || "(unknown)"}`,
    `created: ${d.created ?? "(unknown)"}`,
    `modified: ${d.modified ?? "(unknown)"}`,
    `messageCount: ${d.messageCount}`,
    `model: ${model}`,
    `thinkingLevel: ${d.thinkingLevel}`,
    `state: ${d.alive ? (d.running ? "running" : "loaded (idle)") : "not in memory"}`,
    `totalTokens: input=${d.totalUsage.inputTokens} output=${d.totalUsage.outputTokens} cacheRead=${d.totalUsage.cacheReadTokens} cacheWrite=${d.totalUsage.cacheWriteTokens} cost=${d.totalUsage.cost.toFixed(6)}`,
    `compactionCount: ${d.compaction.count}${d.compaction.lastTokensBefore != null ? ` (lastTokensBefore=${d.compaction.lastTokensBefore})` : ""}`,
    `lastAssistantStatus: ${status}`,
  ];
  if (d.parentSessionId) lines.push(`parentSessionId: ${d.parentSessionId}`);
  lines.push("");
  lines.push(`firstUserMessage:\n${d.firstUserMessage || "(none)"}`);
  lines.push("");
  lines.push(`lastAssistantMessage:\n${d.lastAssistantMessage || "(none)"}`);
  if (d.compaction.lastSummary) {
    lines.push("");
    lines.push(`lastCompactionSummary:\n${d.compaction.lastSummary}`);
  }
  return lines.join("\n");
}

async function getSessionInfo(sessionId: string) {
  const details = await readSessionDetails(sessionId);
  if (!details) {
    const notFound: GetSessionInfoDetails = {
      action: "get_session_info",
      sessionId,
      sessionName: "",
      cwd: "",
      created: null,
      modified: null,
      messageCount: 0,
      model: null,
      thinkingLevel: "off",
      firstUserMessage: "",
      lastAssistantMessage: "",
      lastAssistantStatus: { stopReason: null, error: null },
      totalUsage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 0 },
      compaction: { count: 0, lastTokensBefore: null, lastSummary: null },
      parentSessionId: undefined,
      alive: false,
      running: false,
      error: "not_found",
    };
    return {
      content: [{ type: "text" as const, text: `Error: session not found: ${sessionId}` }],
      details: notFound,
    };
  }
  const payload = sessionInfoPayload(sessionId, details);
  return { content: [{ type: "text" as const, text: sessionInfoText(payload) }], details: payload };
}

type SchedulerWriter = Pick<SchedulerCapability, "proposeChange" | "commitProposal">;

type ClearableField = "model" | "thinkingLevel" | "toolNames" | "maxLifetimeMs" | "notification";

const CLEARABLE_FIELDS: readonly ClearableField[] = ["model", "thinkingLevel", "toolNames", "maxLifetimeMs", "notification"];

const CLEARED_KEYS: Record<ClearableField, readonly (keyof ProposalPayloads["update"])[]> = {
  model: ["provider", "modelId"],
  thinkingLevel: ["thinkingLevel"],
  toolNames: ["toolNames"],
  maxLifetimeMs: ["maxLifetimeMs"],
  notification: ["notification"],
};

interface SchedulerProposalParams {
  kind?: ProposalKind;
  taskId?: string;
  proposeId?: string;
  name?: string;
  cron?: string;
  cwd?: string;
  prompt?: string;
  provider?: string;
  modelId?: string;
  thinkingLevel?: string;
  toolNames?: string[];
  permissionMode?: string;
  maxLifetimeMs?: number;
  timezone?: string;
  enabled?: boolean;
  notification?: SchedulerNotificationParams;
  clearFields?: ClearableField[];
}

interface SchedulerNotificationParams {
  onSuccess?: boolean;
  onError?: boolean;
  onTimeout?: boolean;
  channels: { type: string; recipientId: string; channelId?: string }[];
}

interface ProposeScheduledTaskChangeDetails {
  action: "propose_scheduled_task_change";
  kind: ProposalKind | null;
  proposeId: string;
  summary: string;
  cronText: string | null;
  nextRunAt: number | null;
  nextRunText: string | null;
  expiresAt: number;
  error?: string;
}

interface CommitScheduledTaskChangeDetails {
  action: "commit_scheduled_task_change";
  proposeId: string;
  kind: ProposalKind | null;
  taskId: string | null;
  task: ScheduledTask | null;
  runId: string | null;
  source: string | null;
  error?: string;
}

function schedulerErrorText(error: unknown): string {
  const code = (error as { code?: string }).code;
  const message = error instanceof Error ? error.message : String(error);
  return code ? `Error [${code}]: ${message}` : `Error: ${message}`;
}

function capabilityErrorCode(error: unknown): string | null {
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function asPermissionMode(raw: string | undefined): "full_access" | "auto_deny" | undefined {
  if (raw === "full_access" || raw === "auto_deny") return raw;
  return undefined;
}

function createPayload(params: SchedulerProposalParams): ProposalPayloads["create"] {
  return {
    name: params.name ?? "",
    cron: params.cron ?? "",
    cwd: params.cwd ?? "",
    prompt: params.prompt ?? "",
    enabled: params.enabled,
    provider: params.provider ?? null,
    modelId: params.modelId ?? null,
    thinkingLevel: params.thinkingLevel ?? null,
    toolNames: params.toolNames ?? null,
    permissionMode: asPermissionMode(params.permissionMode),
    maxLifetimeMs: params.maxLifetimeMs ?? null,
    timezone: params.timezone,
    notification: params.notification as ProposalPayloads["create"]["notification"],
  };
}

function updatePayload(params: SchedulerProposalParams): ProposalPayloads["update"] {
  const patch: ProposalPayloads["update"] = { id: params.taskId ?? "" };
  if (params.name !== undefined) patch.name = params.name;
  if (params.cron !== undefined) patch.cron = params.cron;
  if (params.cwd !== undefined) patch.cwd = params.cwd;
  if (params.prompt !== undefined) patch.prompt = params.prompt;
  if (params.provider !== undefined) patch.provider = params.provider;
  if (params.modelId !== undefined) patch.modelId = params.modelId;
  if (params.thinkingLevel !== undefined) patch.thinkingLevel = params.thinkingLevel;
  if (params.toolNames !== undefined) patch.toolNames = params.toolNames;
  if (params.permissionMode !== undefined) patch.permissionMode = asPermissionMode(params.permissionMode);
  if (params.maxLifetimeMs !== undefined) patch.maxLifetimeMs = params.maxLifetimeMs;
  if (params.timezone !== undefined) patch.timezone = params.timezone;
  if (params.notification !== undefined) patch.notification = params.notification as ProposalPayloads["update"]["notification"];
  for (const field of params.clearFields ?? []) {
    for (const key of CLEARED_KEYS[field]) {
      (patch as unknown as Record<string, unknown>)[key] = null;
    }
  }
  return patch;
}

function assertProposalParams(params: SchedulerProposalParams): void {
  const clearFields = params.clearFields ?? [];
  if (clearFields.length === 0) return;
  const unknown = clearFields.filter((field) => !CLEARABLE_FIELDS.includes(field));
  if (unknown.length > 0) {
    throw new SchedulerCapabilityError(
      "validation",
      `unknown clearFields entries: ${unknown.join(", ")}. Allowed: ${CLEARABLE_FIELDS.join(", ")}`,
      "clearFields",
    );
  }
  if (params.kind !== "update") {
    throw new SchedulerCapabilityError(
      "validation",
      "clearFields only applies to kind 'update': an omitted field already keeps its value, and a new task has nothing to clear",
      "clearFields",
    );
  }
  const conflicting = clearFields.filter((field) =>
    CLEARED_KEYS[field].some((key) => (params as Record<string, unknown>)[key] !== undefined),
  );
  if (conflicting.length > 0) {
    throw new SchedulerCapabilityError(
      "validation",
      `field cannot be both set and cleared: ${conflicting.join(", ")}`,
      "clearFields",
    );
  }
}

function assertProposalShape(params: SchedulerProposalParams): void {
  if (params.kind === "update" && params.enabled !== undefined) {
    throw new SchedulerCapabilityError(
      "validation",
      "update does not change the enabled state: use kind 'set_enabled' to pause or resume a task",
      "enabled",
    );
  }
  if (params.kind === "set_enabled" && params.enabled === undefined) {
    throw new SchedulerCapabilityError(
      "validation",
      "set_enabled needs `enabled`: pass true to resume the task or false to pause it",
      "enabled",
    );
  }
}

function proposeByKind(scheduler: SchedulerWriter, params: SchedulerProposalParams) {
  const taskId = params.taskId ?? "";
  switch (params.kind) {
    case "create":
      return scheduler.proposeChange("create", createPayload(params));
    case "update":
      return scheduler.proposeChange("update", updatePayload(params));
    case "delete":
      return scheduler.proposeChange("delete", { id: taskId });
    case "run_now":
      return scheduler.proposeChange("run_now", { id: taskId });
    case "set_enabled":
      return scheduler.proposeChange("set_enabled", { id: taskId, enabled: params.enabled as boolean });
    default:
      return Promise.reject(
        new SchedulerCapabilityError("validation", "kind is required: create, update, delete, run_now or set_enabled", "kind"),
      );
  }
}

function nextRunLine(task: ScheduledTask): string {
  const from = task.nextRunAt ?? cronNextRuns(task.cron, 1, task.timezone)[0] ?? null;
  const cadence = describeCron(task.cron);
  const human = cadence.readable ? cadence.text : task.cron;
  if (from === null) return `${human}，暂无下次运行时间`;
  return `${human}，下次运行 ${formatMoment(from, task.timezone)}`;
}

async function proposeScheduledTaskChange(scheduler: SchedulerWriter, params: SchedulerProposalParams) {
  try {
    assertProposalParams(params);
    assertProposalShape(params);
    const ticket = await proposeByKind(scheduler, params);
    const details: ProposeScheduledTaskChangeDetails = {
      action: "propose_scheduled_task_change",
      kind: ticket.kind,
      proposeId: ticket.proposeId,
      summary: ticket.summary,
      cronText: ticket.cronText,
      nextRunAt: ticket.nextRunAt,
      nextRunText: ticket.nextRunText,
      expiresAt: ticket.expiresAt,
    };
    const text = `${ticket.summary}\n\nproposeId: ${ticket.proposeId}\n把上面这份摘要逐行完整转述给用户：不要压缩成一句，不要省掉权限档位那一行。等用户答复之后再调用 commit_scheduled_task_change；用户否决就不要提交，也不要立刻重提同一个任务。`;
    return { content: [{ type: "text" as const, text }], details };
  } catch (error) {
    return {
      content: [{ type: "text" as const, text: schedulerErrorText(error) }],
      details: {
        action: "propose_scheduled_task_change" as const,
        kind: params.kind ?? null,
        proposeId: "",
        summary: "",
        cronText: null,
        nextRunAt: null,
        nextRunText: null,
        expiresAt: 0,
        error: capabilityErrorCode(error) ?? "error",
      },
    };
  }
}

function commitScheduledTaskChange(
  scheduler: SchedulerWriter,
  params: SchedulerProposalParams,
  turn: PiWorkCallTurn,
) {
  const proposeId = params.proposeId ?? "";
  try {
    const result = scheduler.commitProposal(proposeId, {
      sessionId: turn.sessionId,
      userMessageTimestamps: turn.userMessageTimestamps,
    });
    const details: CommitScheduledTaskChangeDetails = {
      action: "commit_scheduled_task_change",
      proposeId,
      kind: result.kind,
      taskId: result.task?.id ?? null,
      task: result.task,
      runId: result.runId,
      source: result.source,
    };
    return { content: [{ type: "text" as const, text: commitText(result) }], details };
  } catch (error) {
    return {
      content: [{ type: "text" as const, text: schedulerErrorText(error) }],
      details: {
        action: "commit_scheduled_task_change" as const,
        proposeId,
        kind: null,
        taskId: null,
        task: null,
        runId: null,
        source: null,
        error: capabilityErrorCode(error) ?? "error",
      },
    };
  }
}

function commitText(result: { kind: ProposalKind; task: ScheduledTask | null; runId: string | null; source: string }): string {
  if (result.kind === "delete") return `已删除定时任务（来源 ${result.source}）。`;
  if (result.kind === "run_now") return `已立即运行定时任务「${result.task?.name ?? ""}」，run id ${result.runId ?? "-"}。`;
  const task = result.task;
  if (!task) return `已提交（来源 ${result.source}）。`;
  const action = result.kind === "create" ? "已创建" : result.kind === "update" ? "已更新" : "已调整";
  return `${action}定时任务「${task.name}」（id ${task.id}）：${nextRunLine(task)}。来源：${result.source}。`;
}

export function readSessionTurn(ctx: { sessionManager?: ExtensionToolContext["sessionManager"] }): PiWorkCallTurn {
  const sessionManager = ctx.sessionManager;
  const sessionId = sessionManager?.getSessionId() ?? "";
  const entries = sessionManager?.getEntries() ?? [];
  const userMessageTimestamps: number[] = [];
  for (const entry of entries) {
    if (entry.type !== "message" || entry.message.role !== "user") continue;
    const at = Date.parse(entry.timestamp);
    if (Number.isFinite(at)) userMessageTimestamps.push(at);
  }
  return { sessionId, userMessageTimestamps: userMessageTimestamps.slice(-50) };
}

const PiWorkCallParams = Type.Object(
  {
    action: Type.Union(
      [
        Type.Literal("list_recent_sessions"),
        Type.Literal("list_active_sessions"),
        Type.Literal("get_session_info"),
        Type.Literal("list_scheduled_tasks"),
        Type.Literal("get_scheduled_task"),
        Type.Literal("list_task_runs"),
        Type.Literal("get_scheduled_task_options"),
        Type.Literal("propose_scheduled_task_change"),
        Type.Literal("commit_scheduled_task_change"),
        Type.Literal("list_channels"),
        Type.Literal("send_wechat_message"),
      ],
      {
        description:
          "Which Pi Work platform operation to perform. 'list_recent_sessions' lists the most recently modified sessions (use `limit`). 'list_active_sessions' lists sessions currently loaded in memory. 'get_session_info' returns a detail snapshot for one session (use `sessionId`). 'list_scheduled_tasks' lists every scheduled task with its cron described in plain language, enabled state and next/last run times. 'get_scheduled_task' returns the full configuration of one scheduled task (use `taskId`). 'list_task_runs' returns the most recent runs of one scheduled task with status, start time, duration, output summary and session id (use `taskId`, optional `limit`). 'get_scheduled_task_options' returns the choices available when configuring a scheduled task: models with their thinking levels, permission mode values and default, common plus server timezone, the default tool selection for `cwd`, and the allowed working directories. 'propose_scheduled_task_change' validates a scheduled-task change and returns a readable proposal without writing anything (use `kind` and the task fields). 'commit_scheduled_task_change' lands that proposal after the user has replied (use `proposeId`). 'list_channels' returns every configured channel with its connection status, working directory, the WeChat user who bound it and the user ids that have messaged it. 'send_wechat_message' delivers one text message to one of those user ids through a connected channel (use `channelId`, `recipientId` and `text`).",
      },
    ),
    limit: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 50,
        default: 10,
        description: "list_recent_sessions only: number of most recently modified sessions to return (1-50, default 10).",
      }),
    ),
    sessionId: Type.Optional(
      Type.String({
        minLength: 1,
        description: "get_session_info only: the Pi Work session id to inspect (e.g. one returned by list_active_sessions or list_recent_sessions).",
      }),
    ),
    channelId: Type.Optional(
      Type.String({
        minLength: 1,
        description: "send_wechat_message only: the id of the channel to send through, taken from list_channels.",
      }),
    ),
    recipientId: Type.Optional(
      Type.String({
        minLength: 1,
        description: `send_wechat_message only: the WeChat user id to deliver to, ending with ${WECHAT_USER_SUFFIX}, taken from list_channels.`,
      }),
    ),
    text: Type.Optional(
      Type.String({
        description: `send_wechat_message only: the message body, sent verbatim, at most ${MAX_WECHAT_TEXT} chars.`,
      }),
    ),
    kind: Type.Optional(
      Type.Union(
        [
          Type.Literal("create"),
          Type.Literal("update"),
          Type.Literal("delete"),
          Type.Literal("run_now"),
          Type.Literal("set_enabled"),
        ],
        {
          description:
            "propose_scheduled_task_change only: 'create' a new task, 'update' fields of an existing one (strict patch: omitted fields stay, use `clearFields` to empty one), 'delete' one task, 'run_now' trigger one run immediately, 'set_enabled' pause or resume one task.",
        },
      ),
    ),
    proposeId: Type.Optional(
      Type.String({ minLength: 1, description: "commit_scheduled_task_change only: the proposeId returned by the matching proposal." }),
    ),
    name: Type.Optional(Type.String({ description: "create/update: task name." })),
    cron: Type.Optional(
      Type.String({ description: "create/update: standard 5-field cron, or 7-field cron for a one-off. Convert natural language yourself." }),
    ),
    prompt: Type.Optional(Type.String({ description: "create/update: the prompt the scheduled agent run receives." })),
    provider: Type.Optional(Type.String({ description: "create/update: model provider; give it together with modelId." })),
    modelId: Type.Optional(Type.String({ description: "create/update: model id; give it together with provider." })),
    thinkingLevel: Type.Optional(Type.String({ description: "create/update: reasoning effort level." })),
    toolNames: Type.Optional(
      Type.Array(Type.String(), { description: "create/update: tool names the task may use; omit for all tools." }),
    ),
    permissionMode: Type.Optional(
      Type.Union([Type.Literal("full_access"), Type.Literal("auto_deny")], {
        description: "create/update: 'auto_deny' refuses anything needing approval, 'full_access' runs everything unconfirmed.",
      }),
    ),
    maxLifetimeMs: Type.Optional(
      Type.Integer({ minimum: 1000, maximum: 86_400_000, description: "create/update: hard timeout of one run in milliseconds." }),
    ),
    timezone: Type.Optional(Type.String({ description: "create/update: IANA timezone the cron is interpreted in." })),
    enabled: Type.Optional(Type.Boolean({ description: "create: start enabled (default true). set_enabled: target state (required)." })),
    notification: Type.Optional(
      Type.Object(
        {
          onSuccess: Type.Optional(Type.Boolean({ description: "notify when the run succeeds." })),
          onError: Type.Optional(Type.Boolean({ description: "notify when the run fails." })),
          onTimeout: Type.Optional(Type.Boolean({ description: "notify when the run times out." })),
          channels: Type.Array(
            Type.Object(
              {
                type: Type.String({ minLength: 1, description: "channel type, e.g. the ones listed by get_scheduled_task_options." }),
                recipientId: Type.String({ minLength: 1, description: "who receives it." }),
                channelId: Type.Optional(Type.String({ minLength: 1, description: "the platform channel to send through, when the channel type needs one." })),
              },
              { additionalProperties: false },
            ),
            { description: "notification targets; the whole object replaces the task's current notification setting." },
          ),
        },
        { additionalProperties: false },
      ),
    ),
    clearFields: Type.Optional(
      Type.Array(Type.Union([
        Type.Literal("model"),
        Type.Literal("thinkingLevel"),
        Type.Literal("toolNames"),
        Type.Literal("maxLifetimeMs"),
        Type.Literal("notification"),
      ]), {
        description:
          "update only: fields to empty instead of leaving alone. Omitted fields keep their value; list a field here to clear it ('model' clears provider and modelId together).",
      }),
    ),
    taskId: Type.Optional(
      Type.String({
        minLength: 1,
        description:
          "get_scheduled_task / list_task_runs: the scheduled task id (e.g. one returned by list_scheduled_tasks). update/delete/run_now/set_enabled: id of the scheduled task the proposal targets.",
      }),
    ),
    cwd: Type.Optional(
      Type.String({
        minLength: 1,
        description:
          "get_scheduled_task_options only: working directory to report the default tool selection for. Defaults to the server's working directory.",
      }),
    ),
    withTools: Type.Optional(
      Type.Boolean({
        default: false,
        description: "get_scheduled_task_options only: also load the tool list for `cwd`. This starts a temporary agent session, so only pass true when tool names are actually needed.",
      }),
    ),
  },
  { additionalProperties: false },
);

export type PiWorkCallDetails =
  | ListRecentSessionsDetails
  | ListActiveSessionsDetails
  | GetSessionInfoDetails
  | ListScheduledTasksDetails
  | GetScheduledTaskDetails
  | ListTaskRunsDetails
  | GetScheduledTaskOptionsDetails
  | ProposeScheduledTaskChangeDetails
  | CommitScheduledTaskChangeDetails
  | ListChannelsDetails
  | SendWechatMessageDetails;

export interface PiWorkCallTurn {
  sessionId: string;
  userMessageTimestamps: readonly number[];
}

export interface PiWorkCallParamsInput extends SchedulerProposalParams {
  action: PiWorkCallAction;
  limit?: number;
  sessionId?: string;
  withTools?: boolean;
  channelId?: string;
  recipientId?: string;
  text?: string;
}

export async function runPiWorkCall(
  params: PiWorkCallParamsInput,
  scheduler: SchedulerCapability = schedulerCapability,
  turn: PiWorkCallTurn = { sessionId: "", userMessageTimestamps: [] },
  channels: ChannelActionDeps = channelActionDeps,
) {
  switch (params.action) {
    case "list_recent_sessions":
      return listRecentSessions(params.limit);
    case "list_active_sessions":
      return listActiveSessions();
    case "get_session_info":
      return getSessionInfo(params.sessionId ?? "");
    case "list_scheduled_tasks":
      return listScheduledTasks(scheduler);
    case "get_scheduled_task":
      return getScheduledTask(scheduler, params.taskId ?? "");
    case "list_task_runs":
      return listTaskRuns(scheduler, params.taskId ?? "", params.limit);
    case "get_scheduled_task_options":
      return getScheduledTaskOptions(scheduler, {
        cwd: params.cwd ?? process.cwd(),
        withTools: params.withTools === true,
      });
    case "propose_scheduled_task_change":
      return proposeScheduledTaskChange(scheduler, params);
    case "commit_scheduled_task_change":
      return commitScheduledTaskChange(scheduler, params, turn);
    case "list_channels":
      return listChannelSummaries(channels);
    case "send_wechat_message":
      return sendWechatMessage(
        { channelId: params.channelId, recipientId: params.recipientId, text: params.text },
        channels,
      );
  }
}

export const piWorkCallTool = defineTool<typeof PiWorkCallParams, PiWorkCallDetails>({
  name: PI_WORK_CALL_TOOL,
  label: "Pi Work Call",
  description:
    "Call Pi Work platform capabilities. Session actions: 'list_recent_sessions' (most recently modified sessions, newest first, with id/name/first user message; use `limit` 1-50, default 10), 'list_active_sessions' (ids of sessions currently loaded in Pi Work's memory, plus which are running; a session not in memory won't be listed), 'get_session_info' (read-only disk-backed detail snapshot for one session id: sessionName, cwd, created/modified timestamps, messageCount, current model + thinking level, first user message, last assistant message text + stop reason/error, aggregated token usage (input/output/cache + cost), compaction history (count, last tokens-before + summary), parent session, and whether the session is alive/running; returns error not_found when the id doesn't exist). Get a session id first via list_active_sessions or list_recent_sessions, then pass it to get_session_info. Scheduled task actions (read-only): 'list_scheduled_tasks' (every scheduled task with id, name, cron plus its plain-language schedule, enabled state, next and last run times; returns a clear 'no scheduled tasks' line when there are none), 'get_scheduled_task' (full configuration of one task: cron + plain-language schedule, timezone, cwd, prompt, model, thinking level, tool set, permission mode, max lifetime, notification channels, timestamps, next/last run; use `taskId`; returns error not_found when the id doesn't exist), 'list_task_runs' (recent runs of one task, newest first, each with status, startedAt, endedAt, durationMs, output summary, error and sessionId; use `taskId` and optional `limit` 1-50, default 10), 'get_scheduled_task_options' (what can be chosen when configuring a task: models with the thinking levels each supports, permission mode values plus their default, common timezones plus the server timezone, the notification channels this instance can deliver to, the default tool selection for `cwd`, and the allowed working directories; pass `cwd` for the tool selection, and `withTools: true` only when tool names are really needed because that starts a temporary session). All text is truncated when long, and errors come back as stable codes (not_found, validation, name_exists) so you can correct yourself. Scheduled task writes: 'propose_scheduled_task_change' (validate a change and return a proposal summary WITHOUT writing anything; kinds: create / update / delete / run_now / set_enabled) and 'commit_scheduled_task_change' (land that proposal, using the proposeId it returned). 'update' is a strict patch — only the fields you pass change, everything else keeps its value; to EMPTY a field list it in `clearFields` instead of passing a default-like value, and pause/resume goes through kind 'set_enabled' rather than an update. There is no single-step create: (1) use the read actions above (and ask the user about anything you are unsure of) before proposing, (2) call propose_scheduled_task_change and relay its summary to the user VERBATIM — it carries the schedule in words, the next run time, the working directory, the model, the tool set and the permission level in full sentences, with every value you picked for the user marked as a default, (3) call commit_scheduled_task_change only after the user replies, and in that same turn: a second user message invalidates the proposal (error proposal_user_turn_stale) and the change has to be proposed again. A proposal expires after 30 minutes and can be committed once; committing without a user reply is rejected. WeChat delivery: 'list_channels' (every configured channel with id, name, connection status, working directory, the WeChat user who bound the channel as its owner, and the user ids that have messaged it, newest first) and 'send_wechat_message' (deliver one text message to one of those user ids through a connected channel; use `channelId`, `recipientId` ending with @im.wechat and `text`; it writes no channel config, marks the channel expired when WeChat rejects the token, and reports stable error codes validation/not_found/channel_not_connected/no_credentials/send_failed). Sending is a real side effect on someone's phone: list_channels first, name the recipient from its output, and let the user agree before you send.",
  parameters: PiWorkCallParams,
  executionMode: "sequential",
  promptSnippet:
    "Call Pi Work platform APIs: recent/active sessions, session detail, read-only scheduled task views, scheduled task writes (propose a change, relay the summary to the user, commit only after the user replies), and out-of-band WeChat delivery (list_channels, then send_wechat_message to a recipient the user named). Updates are strict patches; emptying a field takes `clearFields`, pausing/resuming takes kind 'set_enabled'.",
  promptGuidelines: [
    "Before asking the user anything about a scheduled task, call get_scheduled_task_options and quote the relevant choices in the question — never dump every timezone or the whole tool catalog into the conversation.",
    "When a scheduled-task request is missing something you cannot infer (schedule, working directory, prompt, name), ask the user instead of filling it in yourself.",
    "When the user hands the decision over, pick one default per open field and mark those fields as defaults in the summary you relay; a default the user cannot see is a guess.",
    "Relay a scheduled-task proposal summary verbatim, line by line — never compress it into one sentence and never drop the permission line.",
    "'Don't ask, just create it' removes the round trip, not the summary: propose, show the summary, and commit only after the user replied to it.",
    "Commit a scheduled-task proposal in the turn right after the user replied to that proposal; once another user message arrives the proposal is dead and has to be proposed again.",
    "When the user declines a scheduled-task proposal, do not commit it and do not propose the same task again in that turn: nothing leaves on a declined proposal, so there is nothing to clean up.",
    "Never raise a scheduled task to full_access on your own: full_access has to come from the user's words, and you must repeat the summary's full-access sentence in your reply.",
    "Offer notifications only when get_scheduled_task_options listed a delivery channel, and pass the agreed target as `notification` so the task actually sends there.",
    "Call list_channels before any WeChat send: its channel ids, its owner and its contacts are the only values send_wechat_message accepts, and a user id it does not list cannot be invented.",
    "Ask the user to name who receives a WeChat message and repeat the channel, the recipient and the text once before sending — the message lands on a real phone and cannot be unsent.",
    "Do not relay a turn's own reply through send_wechat_message: a WeChat-originated session already answers its user, and the tool is for messages the user asked you to deliver out of band.",
  ],
  async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
    return runPiWorkCall(params, schedulerCapability, readSessionTurn(ctx ?? {}));
  },
});
