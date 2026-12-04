import { Type } from "typebox";
import { defineTool, type ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { schedulerCapability, type SchedulerCapability } from "@/lib/server/scheduler/capability";
import {
  channelActionDeps,
  MAX_WECHAT_TEXT,
  WECHAT_USER_SUFFIX,
  type ChannelActionDeps,
} from "./channel-actions";
import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_CATALOG,
  PLATFORM_CAPABILITY_NAMES,
  PI_WORK_CALL_GUIDELINES,
  capabilityArguments,
  type PiWorkCallDetails,
  type PiWorkCallResult,
  type PlatformCapabilityName,
} from "./platform-capabilities";
import { SEARCH_ACTION, searchPlatformCapabilities } from "./platform-search";
import type { PiWorkCallTurn, SchedulerProposalParams } from "./scheduled-task-proposals";

export type { PiWorkCallDetails } from "./platform-capabilities";
export type { PiWorkCallTurn } from "./scheduled-task-proposals";

export const PI_WORK_CALL_TOOL = "pi_work_call";

const PLATFORM_SELECTION_DESCRIPTION = `Which Pi Work platform operation to perform. ${PLATFORM_CAPABILITY_NAMES.map(
  (name) => `'${name}' ${PLATFORM_CAPABILITIES[name].summary}`,
).join(". ")}.`;

const PlatformSelection = Type.Union(
  [...PLATFORM_CAPABILITY_NAMES.map((name) => Type.Literal(name)), Type.Literal(SEARCH_ACTION)],
  { description: PLATFORM_SELECTION_DESCRIPTION },
);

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
    action: PlatformSelection,
    query: Type.Optional(
      Type.String({
        description:
          "search only: one or more words describing what you want to do (case-insensitive). Omit it to list every platform capability with its summary.",
      }),
    ),
    limit: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 50,
        default: 10,
        description:
          "search only: how many matches to show (1-50, default 5). list_recent_sessions only: how many of the most recently modified sessions to return (1-50, default 10).",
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

export interface PiWorkCallParamsInput extends SchedulerProposalParams {
  action: PlatformCapabilityName | typeof SEARCH_ACTION;
  query?: string;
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
): Promise<PiWorkCallResult> {
  if (params.action === SEARCH_ACTION) return searchPlatformCapabilities(params.query, params.limit);
  const name = params.action;
  return PLATFORM_CAPABILITIES[name].run(
    capabilityArguments(name, params as unknown as Record<string, unknown>) as never,
    { scheduler, turn, channels },
  );
}

const SEARCH_DESCRIPTION_HEADER = `Search the platform with action 'search': pass \`query\` (and optional \`limit\`, default 5) and get back each match's name, summary, full parameter schema and usage rules; with no \`query\` it lists every capability. Everything the platform has, one line each:\n${PLATFORM_CAPABILITY_CATALOG}`;

export const piWorkCallTool = defineTool<typeof PiWorkCallParams, PiWorkCallDetails>({
  name: PI_WORK_CALL_TOOL,
  label: "Pi Work Call",
  description:
    SEARCH_DESCRIPTION_HEADER + "\n\nCall Pi Work platform capabilities. Session actions: 'list_recent_sessions' (most recently modified sessions, newest first, with id/name/first user message; use `limit` 1-50, default 10), 'list_active_sessions' (ids of sessions currently loaded in Pi Work's memory, plus which are running; a session not in memory won't be listed), 'get_session_info' (read-only disk-backed detail snapshot for one session id: sessionName, cwd, created/modified timestamps, messageCount, current model + thinking level, first user message, last assistant message text + stop reason/error, aggregated token usage (input/output/cache + cost), compaction history (count, last tokens-before + summary), parent session, and whether the session is alive/running; returns error not_found when the id doesn't exist). Get a session id first via list_active_sessions or list_recent_sessions, then pass it to get_session_info. Scheduled task actions (read-only): 'list_scheduled_tasks' (every scheduled task with id, name, cron plus its plain-language schedule, enabled state, next and last run times; returns a clear 'no scheduled tasks' line when there are none), 'get_scheduled_task' (full configuration of one task: cron + plain-language schedule, timezone, cwd, prompt, model, thinking level, tool set, permission mode, max lifetime, notification channels, timestamps, next/last run; use `taskId`; returns error not_found when the id doesn't exist), 'list_task_runs' (recent runs of one task, newest first, each with status, startedAt, endedAt, durationMs, output summary, error and sessionId; use `taskId` and optional `limit` 1-50, default 10), 'get_scheduled_task_options' (what can be chosen when configuring a task: models with the thinking levels each supports, permission mode values plus their default, common timezones plus the server timezone, the notification channels this instance can deliver to, the default tool selection for `cwd`, and the allowed working directories; pass `cwd` for the tool selection, and `withTools: true` only when tool names are really needed because that starts a temporary session). All text is truncated when long, and errors come back as stable codes (not_found, validation, name_exists) so you can correct yourself. Scheduled task writes: 'propose_scheduled_task_change' (validate a change and return a proposal summary WITHOUT writing anything; kinds: create / update / delete / run_now / set_enabled) and 'commit_scheduled_task_change' (land that proposal, using the proposeId it returned). 'update' is a strict patch — only the fields you pass change, everything else keeps its value; to EMPTY a field list it in `clearFields` instead of passing a default-like value, and pause/resume goes through kind 'set_enabled' rather than an update. There is no single-step create: (1) use the read actions above (and ask the user about anything you are unsure of) before proposing, (2) call propose_scheduled_task_change and relay its summary to the user VERBATIM — it carries the schedule in words, the next run time, the working directory, the model, the tool set and the permission level in full sentences, with every value you picked for the user marked as a default, (3) call commit_scheduled_task_change only after the user replies, and in that same turn: a second user message invalidates the proposal (error proposal_user_turn_stale) and the change has to be proposed again. A proposal expires after 30 minutes and can be committed once; committing without a user reply is rejected. WeChat delivery: 'list_channels' (every configured channel with id, name, connection status, working directory, the WeChat user who bound the channel as its owner, and the user ids that have messaged it, newest first) and 'send_wechat_message' (deliver one text message to one of those user ids through a connected channel; use `channelId`, `recipientId` ending with @im.wechat and `text`; it writes no channel config, marks the channel expired when WeChat rejects the token, and reports stable error codes validation/not_found/channel_not_connected/no_credentials/send_failed). Sending is a real side effect on someone's phone: list_channels first, name the recipient from its output, and let the user agree before you send.",
  parameters: PiWorkCallParams,
  executionMode: "sequential",
  promptSnippet:
    "Call Pi Work platform APIs: recent/active sessions, session detail, read-only scheduled task views, scheduled task writes (propose a change, relay the summary to the user, commit only after the user replies), and out-of-band WeChat delivery (list_channels, then send_wechat_message to a recipient the user named). Updates are strict patches; emptying a field takes `clearFields`, pausing/resuming takes kind 'set_enabled'.",
  promptGuidelines: [...PI_WORK_CALL_GUIDELINES],
  async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
    return runPiWorkCall(params, schedulerCapability, readSessionTurn(ctx ?? {}));
  },
});
