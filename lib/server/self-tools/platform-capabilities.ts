import { Type, type TSchema } from "typebox";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import {
  listChannelSummaries,
  sendWechatMessage,
  type ChannelActionDeps,
  type ListChannelsDetails,
  type SendWechatMessageDetails,
} from "./channel-actions";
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
import { MAX_WECHAT_TEXT, WECHAT_USER_SUFFIX } from "./wechat-limits";
import {
  commitScheduledTaskChange,
  proposeScheduledTaskChange,
  type CommitScheduledTaskChangeDetails,
  type CommitScheduledTaskChangeParams,
  type PiWorkCallTurn,
  type ProposeScheduledTaskChangeDetails,
  type SchedulerProposalParams,
} from "./scheduled-task-proposals";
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
  action: "search";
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
  | GetScheduledTaskOptionsDetails
  | ProposeScheduledTaskChangeDetails
  | CommitScheduledTaskChangeDetails
  | ListChannelsDetails
  | SendWechatMessageDetails
  | PiWorkCallErrorDetails;

export interface PiWorkCallResult {
  content: { type: "text"; text: string }[];
  details: PiWorkCallDetails;
  isError?: boolean;
}

export type PiWorkCallErrorCode = "unknown_capability" | "invalid_arguments";

export interface PiWorkCallErrorDetails {
  action: string;
  error: PiWorkCallErrorCode;
  candidates?: string[];
  failurePaths?: string[];
  unknownFields?: string[];
}

export interface PlatformCapabilityContext {
  scheduler: SchedulerCapability;
  turn: PiWorkCallTurn;
  channels: ChannelActionDeps;
}

export interface PlatformCapability<Args extends object = never> {
  summary: string;
  keywords: readonly string[];
  parameters: TSchema;
  guidelines: readonly string[];
  run: (args: Args, context: PlatformCapabilityContext) => PiWorkCallResult | Promise<PiWorkCallResult>;
}

export interface PlatformCapabilitySpec<Args extends object> {
  summary: string;
  keywords: readonly string[];
  parameters: TSchema;
  guidelines: readonly string[];
  run: (args: Args, context: PlatformCapabilityContext) => PiWorkCallResult | Promise<PiWorkCallResult>;
}

export function definePlatformCapability<Args extends object>(
  spec: PlatformCapabilitySpec<Args>,
): PlatformCapability<never> {
  return spec;
}

const GUIDELINE_OPTIONS_BEFORE_ASKING =
  "Before asking the user anything about a scheduled task, call get_scheduled_task_options and quote the relevant choices in the question — never dump every timezone or the whole tool catalog into the conversation.";
const GUIDELINE_ASK_WHEN_MISSING =
  "When a scheduled-task request is missing something you cannot infer (schedule, working directory, prompt, name), ask the user instead of filling it in yourself.";
const GUIDELINE_MARK_DEFAULTS =
  "When the user hands the decision over, pick one default per open field and mark those fields as defaults in the summary you relay; a default the user cannot see is a guess.";
const GUIDELINE_RELAY_VERBATIM =
  "Relay a scheduled-task proposal summary verbatim, line by line — never compress it into one sentence and never drop the permission line.";
const GUIDELINE_SUMMARY_NOT_ROUND_TRIP =
  "'Don't ask, just create it' removes the round trip, not the summary: propose, show the summary, and commit only after the user replied to it.";
const GUIDELINE_COMMIT_RIGHT_AFTER_REPLY =
  "Commit a scheduled-task proposal in the turn right after the user replied to that proposal; once another user message arrives the proposal is dead and has to be proposed again.";
const GUIDELINE_DECLINED_PROPOSAL =
  "When the user declines a scheduled-task proposal, do not commit it and do not propose the same task again in that turn: nothing leaves on a declined proposal, so there is nothing to clean up.";
const GUIDELINE_FULL_ACCESS_FROM_USER =
  "Never raise a scheduled task to full_access on your own: full_access has to come from the user's words, and you must repeat the summary's full-access sentence in your reply.";
const GUIDELINE_NOTIFICATIONS_FROM_OPTIONS =
  "Offer notifications only when get_scheduled_task_options listed a delivery channel, and pass the agreed target as `notification` so the task actually sends there.";
const GUIDELINE_LIST_CHANNELS_FIRST =
  "Call list_channels before any WeChat send: its channel ids, its owner and its contacts are the only values send_wechat_message accepts, and a user id it does not list cannot be invented.";
const GUIDELINE_RECIPIENT_FROM_USER =
  "Ask the user to name who receives a WeChat message and repeat the channel, the recipient and the text once before sending — the message lands on a real phone and cannot be unsent.";
const GUIDELINE_NO_RELAY_OWN_REPLY =
  "Do not relay a turn's own reply through send_wechat_message: a WeChat-originated session already answers its user, and the tool is for messages the user asked you to deliver out of band.";

export const PI_WORK_CALL_GUIDELINES: readonly string[] = [
  GUIDELINE_OPTIONS_BEFORE_ASKING,
  GUIDELINE_ASK_WHEN_MISSING,
  GUIDELINE_MARK_DEFAULTS,
  GUIDELINE_RELAY_VERBATIM,
  GUIDELINE_SUMMARY_NOT_ROUND_TRIP,
  GUIDELINE_COMMIT_RIGHT_AFTER_REPLY,
  GUIDELINE_DECLINED_PROPOSAL,
  GUIDELINE_FULL_ACCESS_FROM_USER,
  GUIDELINE_NOTIFICATIONS_FROM_OPTIONS,
  GUIDELINE_LIST_CHANNELS_FIRST,
  GUIDELINE_RECIPIENT_FROM_USER,
  GUIDELINE_NO_RELAY_OWN_REPLY,
];

const WECHAT_RECIPIENT_PATTERN = `^.+${WECHAT_USER_SUFFIX.replace(/\./g, "\\.")}$`;

export const PLATFORM_CAPABILITIES = {
  list_recent_sessions: definePlatformCapability<{ limit?: number }>({
    summary: "lists the most recently modified sessions (use `limit`)",
    keywords: ["sessions", "recent", "history", "conversations"],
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
    summary: "lists sessions currently loaded in memory",
    keywords: ["sessions", "active", "running", "memory"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: () => listActiveSessions(),
  }),
  get_session_info: definePlatformCapability<{ sessionId?: string }>({
    summary: "returns a detail snapshot for one session (use `sessionId`)",
    keywords: ["session", "detail", "usage", "compaction"],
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
    summary:
      "lists every scheduled task with its cron described in plain language, enabled state and next/last run times",
    keywords: ["scheduled tasks", "cron", "list", "jobs"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: (_args, { scheduler }) => listScheduledTasks(scheduler),
  }),
  get_scheduled_task: definePlatformCapability<{ taskId?: string }>({
    summary: "returns the full configuration of one scheduled task (use `taskId`)",
    keywords: ["scheduled task", "detail", "configuration"],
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
    summary:
      "returns the most recent runs of one scheduled task with status, start time, duration, output summary and session id (use `taskId`, optional `limit`)",
    keywords: ["runs", "history", "executions", "scheduled task"],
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
  get_scheduled_task_options: definePlatformCapability<{ cwd?: string; withTools?: boolean }>({
    summary:
      "returns the choices available when configuring a scheduled task: models with their thinking levels, permission mode values and default, common plus server timezone, the default tool selection for `cwd`, and the allowed working directories",
    keywords: ["options", "choices", "timezones", "models", "permission mode"],
    parameters: Type.Object(
      {
        cwd: Type.Optional(
          Type.String({
            minLength: 1,
            description:
              "Working directory to report the default tool selection for. Defaults to the server's working directory.",
          }),
        ),
        withTools: Type.Optional(
          Type.Boolean({
            default: false,
            description:
              "Also load the tool list for `cwd`. This starts a temporary agent session, so only pass true when tool names are actually needed.",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [GUIDELINE_OPTIONS_BEFORE_ASKING],
    run: (args, { scheduler }) =>
      getScheduledTaskOptions(scheduler, {
        cwd: args.cwd ?? process.cwd(),
        withTools: args.withTools === true,
      }),
  }),
  propose_scheduled_task_change: definePlatformCapability<SchedulerProposalParams>({
    summary:
      "validates a scheduled-task change and returns a readable proposal without writing anything — no side effect until it is committed (use `kind` and the task fields)",
    keywords: ["scheduled task", "proposal", "create", "update", "delete", "run now", "pause", "resume"],
    parameters: Type.Object(
      {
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
                "'create' a new task, 'update' fields of an existing one (strict patch: omitted fields stay, use `clearFields` to empty one), 'delete' one task, 'run_now' trigger one run immediately, 'set_enabled' pause or resume one task.",
            },
          ),
        ),
        taskId: Type.Optional(
          Type.String({ minLength: 1, description: "Id of the scheduled task the proposal targets." }),
        ),
        name: Type.Optional(Type.String({ description: "create/update: task name." })),
        cron: Type.Optional(
          Type.String({
            description: "create/update: standard 5-field cron, or 7-field cron for a one-off. Convert natural language yourself.",
          }),
        ),
        cwd: Type.Optional(Type.String({ description: "create/update: working directory the scheduled agent run starts in." })),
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
        enabled: Type.Optional(
          Type.Boolean({ description: "create: start enabled (default true). set_enabled: target state (required)." }),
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
                    type: Type.String({
                      minLength: 1,
                      description: "channel type, e.g. the ones listed by get_scheduled_task_options.",
                    }),
                    recipientId: Type.String({ minLength: 1, description: "who receives it." }),
                    channelId: Type.Optional(
                      Type.String({
                        minLength: 1,
                        description: "the platform channel to send through, when the channel type needs one.",
                      }),
                    ),
                  },
                  { additionalProperties: false },
                ),
                { description: "notification targets; the whole object replaces the task's current notification setting." },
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
      GUIDELINE_ASK_WHEN_MISSING,
      GUIDELINE_MARK_DEFAULTS,
      GUIDELINE_RELAY_VERBATIM,
      GUIDELINE_SUMMARY_NOT_ROUND_TRIP,
      GUIDELINE_DECLINED_PROPOSAL,
      GUIDELINE_FULL_ACCESS_FROM_USER,
      GUIDELINE_NOTIFICATIONS_FROM_OPTIONS,
    ],
    run: (args, { scheduler }) => proposeScheduledTaskChange(scheduler, args),
  }),
  commit_scheduled_task_change: definePlatformCapability<CommitScheduledTaskChangeParams>({
    summary:
      "writes that proposal into the scheduled-task store after the user has replied — a real change, and it can grant full_access (use `proposeId`)",
    keywords: ["scheduled task", "commit", "apply", "confirm"],
    parameters: Type.Object(
      {
        proposeId: Type.Optional(
          Type.String({ minLength: 1, description: "The proposeId returned by the matching proposal." }),
        ),
      },
      { additionalProperties: false },
    ),
    guidelines: [GUIDELINE_COMMIT_RIGHT_AFTER_REPLY],
    run: (args, { scheduler, turn }) => commitScheduledTaskChange(scheduler, args, turn),
  }),
  list_channels: definePlatformCapability<Record<string, never>>({
    summary:
      "returns every configured channel with its connection status, working directory, the WeChat user who bound it and the user ids that have messaged it",
    keywords: ["channels", "wechat", "contacts", "recipients"],
    parameters: Type.Object({}, { additionalProperties: false }),
    guidelines: [],
    run: (_args, { channels }) => listChannelSummaries(channels),
  }),
  send_wechat_message: definePlatformCapability<{
    channelId?: string;
    recipientId?: string;
    text?: string;
  }>({
    summary:
      "sends one real text message to one of those user ids through a connected channel — it lands on someone's phone and cannot be unsent (use `channelId`, `recipientId` and `text`)",
    keywords: ["wechat", "message", "send", "deliver", "notify"],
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
    run: (args, { channels }) => sendWechatMessage(args, channels),
  }),
} satisfies Record<string, PlatformCapability<never>>;

export type PlatformCapabilityName = keyof typeof PLATFORM_CAPABILITIES;

export const PLATFORM_CAPABILITY_NAMES = Object.keys(PLATFORM_CAPABILITIES) as PlatformCapabilityName[];

export function platformCapabilitySummaryLine(name: PlatformCapabilityName): string {
  return `${name} — ${PLATFORM_CAPABILITIES[name].summary}`;
}

export const PLATFORM_CAPABILITY_CATALOG = PLATFORM_CAPABILITY_NAMES.map(platformCapabilitySummaryLine).join("\n");

export function capabilityArguments(
  name: PlatformCapabilityName,
  params: Record<string, unknown>,
): Record<string, unknown> {
  const schema = PLATFORM_CAPABILITIES[name].parameters as { properties?: Record<string, unknown> };
  const args: Record<string, unknown> = {};
  for (const field of Object.keys(schema.properties ?? {})) {
    if (params[field] !== undefined) args[field] = params[field];
  }
  return args;
}
