import { Type, type TSchema } from "typebox";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import { PI_WORK_CALL_SEARCH_ACTION } from "@/lib/shared/pi-work-call-actions";
import {
  listChannelSummaries,
  sendWechatMessage,
  type ChannelActionDeps,
  type ListChannelsDetails,
  type SendWechatMessageDetails,
} from "./channel-actions";
import {
  findDingtalkTarget,
  FIND_DINGTALK_TARGET_GUIDELINES,
  sendDingtalkMessage,
  SEND_DINGTALK_MESSAGE_GUIDELINES,
  MAX_DINGTALK_TEXT,
  type DingtalkActionDeps,
  type DingtalkSendDetails,
  type DingtalkTargetDetails,
} from "./dingtalk-actions";
import {
  readDingtalkMessages,
  READ_DINGTALK_MESSAGES_GUIDELINES,
  type DingtalkReadDetails,
} from "./dingtalk-read-actions";
import {
  getScheduledTask,
  listModels,
  listScheduledTasks,
  listTaskRuns,
  listTools,
  listWorkspaces,
  type GetScheduledTaskDetails,
  type ListModelsDetails,
  type ListScheduledTasksDetails,
  type ListTaskRunsDetails,
  type ListToolsDetails,
  type ListWorkspacesDetails,
} from "./scheduled-task-actions";
import { MAX_WECHAT_TEXT, WECHAT_USER_SUFFIX } from "./wechat-limits";
import {
  changeScheduledTask,
  type ChangeScheduledTaskDetails,
  type PiWorkCallTurn,
  type ScheduledTaskChangeParams,
} from "./scheduled-task-changes";
import {
  getSessionInfo,
  listActiveSessions,
  listRecentSessions,
  type GetSessionInfoDetails,
  type ListActiveSessionsDetails,
  type ListRecentSessionsDetails,
} from "./session-actions";

export interface PlatformSearchMatch {
  name: PlatformCapabilityName;
  summary: string;
}

export interface PlatformSearchDetails {
  action: typeof PI_WORK_CALL_SEARCH_ACTION;
  query: string;
  matches: PlatformSearchMatch[];
}

export type PiWorkCallDetails =
  | PlatformSearchDetails
  | ListRecentSessionsDetails
  | ListActiveSessionsDetails
  | GetSessionInfoDetails
  | ListScheduledTasksDetails
  | GetScheduledTaskDetails
  | ListTaskRunsDetails
  | ListModelsDetails
  | ListWorkspacesDetails
  | ListToolsDetails
  | ChangeScheduledTaskDetails
  | ListChannelsDetails
  | SendWechatMessageDetails
  | DingtalkTargetDetails
  | DingtalkReadDetails
  | DingtalkSendDetails
  | PiWorkCallErrorDetails;

export interface PiWorkCallResult {
  content: { type: "text"; text: string }[];
  details: PiWorkCallDetails;
  isError?: boolean;
}

export type PiWorkCallErrorCode = "unknown_capability" | "invalid_arguments";

export interface PiWorkCallErrorDetails {
  capability: string;
  error: PiWorkCallErrorCode;
  candidates?: string[];
  failurePaths?: string[];
  unknownFields?: string[];
}

export interface PlatformCapabilityContext {
  scheduler: SchedulerCapability;
  turn: PiWorkCallTurn;
  channels: ChannelActionDeps;
  dingtalk: DingtalkActionDeps;
}

export interface PlatformCapability {
  summary: string;
  keywords: readonly string[];
  parameters: TSchema;
  guidelines: readonly string[];
  run: (args: unknown, context: PlatformCapabilityContext) => PiWorkCallResult | Promise<PiWorkCallResult>;
}

export function definePlatformCapability<Args extends object>(
  spec: Omit<PlatformCapability, "run"> & {
    run: (args: Args, context: PlatformCapabilityContext) => PiWorkCallResult | Promise<PiWorkCallResult>;
  },
): PlatformCapability {
  return spec as PlatformCapability;
}

const GUIDELINE_CHANGE_IS_ONE_CALL =
  "A scheduled-task change is one `change_scheduled_task` call: it validates and writes in the same step, so never ask the user for a confirmation the request did not require.";
const GUIDELINE_ASK_WHEN_MISSING =
  "When a scheduled-task request is missing something you cannot infer (schedule, working directory, prompt, name), ask the user instead of filling it in yourself.";
const GUIDELINE_REPORT_SUMMARY =
  "After every scheduled-task change, relay the returned summary — one line per fact, never compressed into a sentence — so the user sees what was actually written.";
const GUIDELINE_STATE_FULL_ACCESS =
  "Whenever the summary carries full_access, repeat its sentence in your reply: that task runs tool calls, writes and shell commands with no human confirmation.";
const GUIDELINE_LOOK_UP_BEFORE_GUESSING =
  "Pick a model from list_models, a working directory from list_workspaces and tool names from list_tools instead of guessing; list_tools starts a probe session, so call it only when tool names are actually needed.";
const GUIDELINE_NOTIFICATIONS_NEED_CHANNEL =
  "Set `notification` only for a channel that list_channels reports, passing the channel id and a recipient it listed; without one the run has nowhere to deliver.";
const GUIDELINE_LIST_CHANNELS_FIRST =
  "Call list_channels before any WeChat send: its channel ids, its owner and its contacts are the only values send_wechat_message accepts, and a user id it does not list cannot be invented.";
const GUIDELINE_RECIPIENT_FROM_USER =
  "Ask the user to name who receives a WeChat message and repeat the channel, the recipient and the text once before sending — the message lands on a real phone and cannot be unsent.";
const GUIDELINE_NO_RELAY_OWN_REPLY =
  "Do not relay a turn's own reply through send_wechat_message: a WeChat-originated session already answers its user, and the tool is for messages the user asked you to deliver out of band.";

export const PLATFORM_SHARED_GUIDELINES: readonly string[] = [GUIDELINE_LOOK_UP_BEFORE_GUESSING];

const WECHAT_RECIPIENT_PATTERN = `^.+${WECHAT_USER_SUFFIX.replace(/\./g, "\\.")}$`;

export const PLATFORM_CAPABILITIES = {
  list_recent_sessions: definePlatformCapability<{ limit?: number }>({
    summary: "recently modified sessions (`limit`)",
    keywords: ["sessions", "recent", "history", "conversations", "会话", "最近会话"],
    parameters: Type.Object(
      {
        limit: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: 50,
            default: 10,
            description: "How many of the most recently modified sessions to return (1-50, default 10).",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [],
    run: (args) => listRecentSessions(args.limit),
  }),
  list_active_sessions: definePlatformCapability<Record<string, never>>({
    summary: "sessions loaded in memory",
    keywords: ["sessions", "active", "running", "memory", "会话", "活跃会话"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: () => listActiveSessions(),
  }),
  get_session_info: definePlatformCapability<{ sessionId?: string }>({
    summary: "detail snapshot of one session (`sessionId`)",
    keywords: ["session", "detail", "usage", "compaction", "会话", "会话详情"],
    parameters: Type.Object(
      {
        sessionId: Type.Optional(
          Type.String({
            minLength: 1,
            description:
              "The Pi Work session id to inspect (e.g. one returned by list_active_sessions or list_recent_sessions).",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [],
    run: (args) => getSessionInfo(args.sessionId ?? ""),
  }),
  list_scheduled_tasks: definePlatformCapability<Record<string, never>>({
    summary: "all scheduled tasks with schedule and next run",
    keywords: ["scheduled tasks", "cron", "list", "jobs", "定时任务", "任务列表"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: (_args, { scheduler }) => listScheduledTasks(scheduler),
  }),
  get_scheduled_task: definePlatformCapability<{ taskId?: string }>({
    summary: "one task's full config (`taskId`)",
    keywords: ["scheduled task", "detail", "configuration", "定时任务", "任务详情"],
    parameters: Type.Object(
      {
        taskId: Type.Optional(
          Type.String({
            minLength: 1,
            description: "The scheduled task id (e.g. one returned by list_scheduled_tasks).",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [],
    run: (args, { scheduler }) => getScheduledTask(scheduler, args.taskId ?? ""),
  }),
  list_task_runs: definePlatformCapability<{ taskId?: string; limit?: number }>({
    summary: "recent runs of one task (`taskId`)",
    keywords: ["runs", "history", "executions", "scheduled task", "定时任务", "运行记录"],
    parameters: Type.Object(
      {
        taskId: Type.Optional(
          Type.String({
            minLength: 1,
            description: "The scheduled task id (e.g. one returned by list_scheduled_tasks).",
          }),
        ),
        limit: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: 50,
            default: 10,
            description: "How many of the most recent runs to return (1-50, default 10).",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [],
    run: (args, { scheduler }) => listTaskRuns(scheduler, args.taskId ?? "", args.limit),
  }),
  list_models: definePlatformCapability<Record<string, never>>({
    summary: "selectable models with their thinking levels",
    keywords: ["models", "provider", "model id", "thinking level", "模型", "推理档位"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: (_args, { scheduler }) => listModels(scheduler),
  }),
  list_workspaces: definePlatformCapability<Record<string, never>>({
    summary: "working directories and their default tools",
    keywords: ["workspaces", "cwd", "directories", "roots", "工作目录", "允许目录"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: (_args, { scheduler }) => listWorkspaces(scheduler),
  }),
  list_tools: definePlatformCapability<{ cwd?: string }>({
    summary: "tool names for one directory (`cwd`)",
    keywords: ["tools", "tool names", "capabilities", "工具", "工具清单"],
    parameters: Type.Object(
      {
        cwd: Type.Optional(
          Type.String({
            minLength: 1,
            description: "Working directory to probe; defaults to the server's working directory.",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [GUIDELINE_LOOK_UP_BEFORE_GUESSING],
    run: (args, { scheduler }) => listTools(scheduler, args.cwd ?? process.cwd()),
  }),
  change_scheduled_task: definePlatformCapability<ScheduledTaskChangeParams>({
    summary: "creates, updates, deletes, pauses, resumes or runs a task — writes immediately",
    keywords: [
      "scheduled task",
      "create",
      "update",
      "delete",
      "run now",
      "pause",
      "resume",
      "model",
      "thinking level",
      "定时任务",
      "新建任务",
      "修改任务",
      "删除任务",
    ],
    parameters: Type.Object(
      {
        kind: Type.Union(
          [
            Type.Literal("create"),
            Type.Literal("update"),
            Type.Literal("delete"),
            Type.Literal("run_now"),
            Type.Literal("set_enabled"),
          ],
          {
            description:
              "'create' a new task, 'update' fields of an existing one (strict patch: omitted fields stay, use `clearFields` to empty one), 'delete' one task, 'run_now' trigger one run immediately, 'set_enabled' pause or resume one task.",
          },
        ),
        taskId: Type.Optional(
          Type.String({ minLength: 1, description: "Id of the scheduled task the change targets." }),
        ),
        name: Type.Optional(Type.String({ description: "create/update: task name." })),
        cron: Type.Optional(
          Type.String({
            description:
              "create/update: standard 5-field cron, or 7-field cron for a one-off. Convert natural language yourself.",
          }),
        ),
        cwd: Type.Optional(
          Type.String({ description: "create/update: working directory the scheduled agent run starts in." }),
        ),
        prompt: Type.Optional(
          Type.String({ description: "create/update: the prompt the scheduled agent run receives." }),
        ),
        provider: Type.Optional(
          Type.String({ description: "create/update: model provider; give it together with modelId." }),
        ),
        modelId: Type.Optional(
          Type.String({ description: "create/update: model id; give it together with provider." }),
        ),
        thinkingLevel: Type.Optional(
          Type.String({
            description: "create/update: reasoning effort level; list_models reports the supported ones per model.",
          }),
        ),
        toolNames: Type.Optional(
          Type.Array(Type.String(), { description: "create/update: tool names the task may use; omit for all tools." }),
        ),
        sandboxMode: Type.Optional(
          Type.Union([Type.Literal("read-only"), Type.Literal("workspace-write"), Type.Literal("full-access")], {
            description:
              "create/update: how much of the file system the run may write: 'read-only' writes nothing, 'workspace-write' writes the task's working directory and the temp dir, 'full-access' writes anywhere.",
          }),
        ),
        approval: Type.Optional(
          Type.Union([Type.Literal("ask"), Type.Literal("never")], {
            description:
              "create/update: 'ask' lets a run request a wider sandbox mode for one call, but nobody is there to answer so such a request is refused; 'never' refuses every request without asking.",
          }),
        ),
        maxLifetimeMs: Type.Optional(
          Type.Integer({
            minimum: 1000,
            maximum: 86_400_000,
            description: "create/update: hard timeout of one run in milliseconds.",
          }),
        ),
        timezone: Type.Optional(
          Type.String({ description: "create/update: IANA timezone the cron is interpreted in." }),
        ),
        enabled: Type.Optional(
          Type.Boolean({
            description:
              "create/update: whether the task runs on schedule (create defaults to true); set_enabled: required target state.",
          }),
        ),
        notification: Type.Optional(
          Type.Object(
            {
              onSuccess: Type.Optional(Type.Boolean({ description: "notify when the run succeeds." })),
              onError: Type.Optional(Type.Boolean({ description: "notify when the run fails." })),
              onTimeout: Type.Optional(Type.Boolean({ description: "notify when the run times out." })),
              channels: Type.Array(
                Type.Object(
                  {
                    type: Type.String({ minLength: 1, description: "channel type, as list_channels reports it." }),
                    recipientId: Type.String({ minLength: 1, description: "who receives it." }),
                    channelId: Type.Optional(
                      Type.String({ minLength: 1, description: "the platform channel to send through." }),
                    ),
                  },
                  { additionalProperties: false },
                ),
                {
                  description:
                    "notification targets; the whole object replaces the task's current notification setting.",
                },
              ),
            },
            {
              additionalProperties: false,
              description:
                "create/update: where run outcomes are delivered; the whole object replaces the task's current notification setting.",
            },
          ),
        ),
        clearFields: Type.Optional(
          Type.Array(
            Type.Union([
              Type.Literal("model"),
              Type.Literal("thinkingLevel"),
              Type.Literal("toolNames"),
              Type.Literal("maxLifetimeMs"),
              Type.Literal("notification"),
            ]),
            {
              description:
                "update only: fields to empty instead of leaving alone. Omitted fields keep their value; list a field here to clear it ('model' clears provider and modelId together).",
            },
          ),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [
      GUIDELINE_CHANGE_IS_ONE_CALL,
      GUIDELINE_ASK_WHEN_MISSING,
      GUIDELINE_REPORT_SUMMARY,
      GUIDELINE_STATE_FULL_ACCESS,
      GUIDELINE_LOOK_UP_BEFORE_GUESSING,
      GUIDELINE_NOTIFICATIONS_NEED_CHANNEL,
    ],
    run: (args, { scheduler, turn }) => changeScheduledTask(scheduler, args, turn),
  }),
  list_channels: definePlatformCapability<Record<string, never>>({
    summary: "configured channels with status and contacts",
    keywords: ["channels", "wechat", "contacts", "recipients", "渠道", "微信", "联系人"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: (_args, { channels }) => listChannelSummaries(channels),
  }),
  send_wechat_message: definePlatformCapability<{
    channelId?: string;
    recipientId?: string;
    text?: string;
  }>({
    summary: "sends real text to a recipient — lands on a phone, cannot be unsent",
    keywords: ["wechat", "message", "send", "deliver", "notify", "发微信", "发送消息", "通知"],
    parameters: Type.Object(
      {
        channelId: Type.Optional(
          Type.String({
            minLength: 1,
            description: "The id of the channel to send through, taken from list_channels.",
          }),
        ),
        recipientId: Type.Optional(
          Type.String({
            minLength: 1,
            pattern: WECHAT_RECIPIENT_PATTERN,
            description: `The WeChat user id to deliver to, ending with ${WECHAT_USER_SUFFIX}, taken from list_channels.`,
          }),
        ),
        text: Type.Optional(
          Type.String({
            minLength: 1,
            maxLength: MAX_WECHAT_TEXT,
            description: `The message body, sent verbatim, at most ${MAX_WECHAT_TEXT} chars.`,
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [GUIDELINE_LIST_CHANNELS_FIRST, GUIDELINE_RECIPIENT_FROM_USER, GUIDELINE_NO_RELAY_OWN_REPLY],
    run: (args, { channels, turn }) => sendWechatMessage(args, channels, turn.sessionId),
  }),
  find_dingtalk_target: definePlatformCapability<{
    target?: string;
    query?: string;
    limit?: number;
    cursor?: string;
  }>({
    summary: "finds DingTalk people, groups or one conversation's profile and members (`target`, `query`) — read-only",
    keywords: [
      "dingtalk",
      "ding",
      "person",
      "contact",
      "group",
      "conversation",
      "members",
      "userId",
      "openConversationId",
      "钉钉",
      "找人",
      "找群",
      "群成员",
      "通讯录",
      "会话",
    ],
    parameters: Type.Object(
      {
        target: Type.Optional(
          Type.Union([Type.Literal("person"), Type.Literal("group"), Type.Literal("conversation")], {
            description:
              "'person' searches the contact directory by name, 'group' searches the groups the user belongs to by name, 'conversation' reads one conversation's profile and members.",
          }),
        ),
        query: Type.Optional(
          Type.String({
            minLength: 1,
            description:
              "The name to look up; for 'conversation' either an openConversationId returned earlier or a group name to resolve first.",
          }),
        ),
        limit: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: 50,
            default: 20,
            description: "How many candidates or members to return (1-50, default 20).",
          }),
        ),
        cursor: Type.Optional(
          Type.String({
            description: "conversation only: the nextCursor from a previous call, to read the next page of members.",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: FIND_DINGTALK_TARGET_GUIDELINES,
    run: (args, { dingtalk }) => findDingtalkTarget(args, dingtalk),
  }),
  read_dingtalk_messages: definePlatformCapability<{
    read?: string;
    target?: string;
    since?: string;
    until?: string;
    limit?: number;
    cursor?: string;
  }>({
    summary:
      "reads who you are, your @-mentions, unread conversations, one conversation's history, keyword hits or group members (`read`) — read-only, one page",
    keywords: [
      "dingtalk",
      "messages",
      "read",
      "mentions",
      "at me",
      "unread",
      "history",
      "search messages",
      "who am i",
      "group members",
      "钉钉",
      "读消息",
      "@我",
      "未读",
      "聊天记录",
      "搜消息",
      "我是谁",
      "群成员",
    ],
    parameters: Type.Object(
      {
        read: Type.Optional(
          Type.Union(
            [
              Type.Literal("identity"),
              Type.Literal("mentions"),
              Type.Literal("unread"),
              Type.Literal("history"),
              Type.Literal("search"),
              Type.Literal("members"),
            ],
            {
              description:
                "'identity' reads the signed-in account and its org, 'mentions' reads messages that @-mention you, 'unread' lists conversations with unread messages, 'history' reads one conversation's messages, 'search' finds messages by keyword, 'members' lists one group's members.",
            },
          ),
        ),
        target: Type.Optional(
          Type.String({
            minLength: 1,
            description:
              "The keyword for 'search'; for 'history' and 'members' either an openConversationId returned earlier or a group name to resolve first. Not used by the other reads.",
          }),
        ),
        since: Type.Optional(
          Type.String({
            description:
              "ISO-8601 lower time bound for 'mentions' and 'search'; for 'history' it reads forward from this moment instead of reading back.",
          }),
        ),
        until: Type.Optional(
          Type.String({
            description:
              "ISO-8601 upper time bound for 'mentions' and 'search'; for 'history' it reads back from this moment. 'history' takes `since` or `until`, never both.",
          }),
        ),
        limit: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: 50,
            default: 20,
            description: "How many messages, conversations or members to return (1-50, default 20).",
          }),
        ),
        cursor: Type.Optional(
          Type.String({
            description:
              "The nextCursor from a previous call of the same read, to fetch the next page; omit it to read the first page.",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: READ_DINGTALK_MESSAGES_GUIDELINES,
    run: (args, { dingtalk }) => readDingtalkMessages(args, dingtalk),
  }),
  send_dingtalk_message: definePlatformCapability<{
    target?: string;
    recipient?: string;
    text?: string;
    markdown?: boolean;
  }>({
    summary: "sends a real DingTalk message to a person or group — arrives at once, cannot be unsent",
    keywords: [
      "dingtalk",
      "ding",
      "send",
      "message",
      "notify",
      "direct message",
      "group chat",
      "钉钉",
      "发钉钉",
      "发送消息",
      "发通知",
      "单聊",
      "群聊",
    ],
    parameters: Type.Object(
      {
        target: Type.Optional(
          Type.Union([Type.Literal("person"), Type.Literal("group")], {
            description: "'person' delivers to one person's single chat, 'group' delivers into one group chat.",
          }),
        ),
        recipient: Type.Optional(
          Type.String({
            minLength: 1,
            description:
              "Who receives it: for 'person' a userId, an openDingTalkId, or a name looked up in the contact directory; for 'group' an openConversationId or a group name. A name that matches several people or groups comes back as candidates and nothing is sent.",
          }),
        ),
        text: Type.Optional(
          Type.String({
            minLength: 1,
            maxLength: MAX_DINGTALK_TEXT,
            description: `The message body, sent verbatim over stdin at most ${MAX_DINGTALK_TEXT} chars; line breaks and Markdown survive.`,
          }),
        ),
        markdown: Type.Optional(
          Type.Boolean({
            default: true,
            description:
              "Send as Markdown (default true) so headings, lists and tables render; false sends plain text.",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: SEND_DINGTALK_MESSAGE_GUIDELINES,
    run: (args, { dingtalk }) => sendDingtalkMessage(args, dingtalk),
  }),
} satisfies Record<string, PlatformCapability>;

export type PlatformCapabilityName = keyof typeof PLATFORM_CAPABILITIES;

export const PLATFORM_CAPABILITY_NAMES = Object.keys(PLATFORM_CAPABILITIES) as PlatformCapabilityName[];

export function platformCapabilitySummaryLine(name: PlatformCapabilityName): string {
  return `${name} — ${PLATFORM_CAPABILITIES[name].summary}`;
}
