import { api } from "@/lib/server/wechat";
import { askMother, isInsideAgentHost } from "@/lib/server/agent-host/action-client";
import type { AgentHostActionCommand, AgentHostWechatSendResult } from "@/lib/shared/agent-host-protocol";
import { getChannel, listChannels, updateChannel } from "@/lib/server/channels/db";
import { loadChannelAccount } from "@/lib/server/channels/credentials";
import { listActivitySenders, pushActivity } from "@/lib/server/channels/activity";
import { listRecipients, rememberRecipient } from "@/lib/server/channels/recipients";
import type { ChannelRecipient } from "@/lib/server/channels/recipients";
import type { ActivitySender } from "@/lib/server/channels/activity";
import type { ChannelRecord, ChannelStatus } from "@/lib/shared/channels/types";
import type { WeChatAccount } from "@/lib/shared/wechat/types";
import { truncate } from "./text";
import { MAX_WECHAT_TEXT, WECHAT_USER_SUFFIX } from "./wechat-limits";

const RECIPIENT_LIMIT = 10;
const TOKEN_REJECTED = /expired|invalid.*token|401/i;

export type ChannelActionErrorCode =
  "internal" | "validation" | "not_found" | "channel_not_connected" | "no_credentials" | "send_failed";

export interface ChannelRecipientSummary {
  userId: string;
  lastSeenAt: string;
}

export interface ChannelSummary {
  id: string;
  name: string;
  status: ChannelStatus;
  workspaceId: string | null;
  owner: string | null;
  recipients: ChannelRecipientSummary[];
}

export interface ListChannelsDetails {
  capability: "list_channels";
  channels: ChannelSummary[];
  count: number;
  error?: ChannelActionErrorCode;
  errorMessage?: string;
}

export interface SendWechatMessageDetails {
  capability: "send_wechat_message";
  channelId: string;
  recipientId: string;
  textLength: number;
  sent: boolean;
  error?: ChannelActionErrorCode;
  errorMessage?: string;
}

export interface ChannelActionDeps {
  listChannels: () => ChannelRecord[];
  getChannel: (id: string) => ChannelRecord | null;
  loadAccount: (channelId: string) => WeChatAccount | null;
  listRecipients: (channelId: string, limit: number) => ChannelRecipient[];
  listActivitySenders: (channelId: string, limit: number) => ActivitySender[];
  sendText: (input: {
    baseUrl: string;
    token: string;
    to: string;
    text: string;
    clientId: string;
  }) => Promise<{ ret?: number; errmsg?: string }>;
  newClientId: () => string;
  recordSent: (channelId: string, recipientId: string, text: string) => void;
  markExpired: (channelId: string) => void;
}

export const channelActionDeps: ChannelActionDeps = {
  listChannels,
  getChannel,
  loadAccount: loadChannelAccount,
  listRecipients,
  listActivitySenders,
  sendText: (input) => api.sendTextMessage(input),
  newClientId: () => api.newClientId(),
  recordSent: (channelId, recipientId, text) => {
    pushActivity(channelId, { kind: "reply", fromUserId: recipientId, text });
    rememberRecipient(channelId, recipientId);
  },
  markExpired: (channelId) => updateChannel(channelId, { status: "expired" }),
};

type TextResult<T> = { content: { type: "text"; text: string }[]; details: T };

function result<T>(text: string, details: T): TextResult<T> {
  return { content: [{ type: "text", text: truncate(text) }], details };
}

function failure<T extends { error?: ChannelActionErrorCode; errorMessage?: string }>(
  details: T,
  code: ChannelActionErrorCode,
  message: string,
): TextResult<T> {
  return result(`Error [${code}]: ${message}`, { ...details, error: code, errorMessage: message });
}

function mergeRecipients(channel: ChannelRecord, deps: ChannelActionDeps): ChannelRecipientSummary[] {
  const contacts = new Map<string, string>();
  for (const recipient of deps.listRecipients(channel.id, RECIPIENT_LIMIT)) {
    contacts.set(recipient.userId, recipient.lastSeenAt);
  }
  for (const sender of deps.listActivitySenders(channel.id, RECIPIENT_LIMIT)) {
    const previous = contacts.get(sender.userId);
    if (!previous || previous < sender.lastSeenAt) contacts.set(sender.userId, sender.lastSeenAt);
  }
  return [...contacts.entries()]
    .sort((left, right) => right[1].localeCompare(left[1]))
    .slice(0, RECIPIENT_LIMIT)
    .map(([userId, lastSeenAt]) => ({ userId, lastSeenAt }));
}

function summarizeChannel(channel: ChannelRecord, deps: ChannelActionDeps): ChannelSummary {
  return {
    id: channel.id,
    name: channel.name,
    status: channel.status,
    workspaceId: channel.workspaceId,
    owner: channel.userId,
    recipients: mergeRecipients(channel, deps),
  };
}

function recipientLines(channel: ChannelSummary): string[] {
  const owner = channel.owner ?? "none (no WeChat user bound to this channel yet)";
  const contacts = channel.recipients.map((recipient) => `${recipient.userId} (last seen ${recipient.lastSeenAt})`);
  return [
    `   owner: ${owner}${channel.owner ? " — the WeChat user who bound this channel" : ""}`,
    contacts.length
      ? `   contacts: ${contacts.join(", ")}`
      : "   contacts: none yet — only the owner can be messaged until someone talks to this channel",
  ];
}

function channelsText(channels: ChannelSummary[]): string {
  if (channels.length === 0) return "No channels configured.";
  const lines = channels.map((channel, index) => {
    const head = `${index + 1}. id=${channel.id} name=${channel.name} status=${channel.status} workspace=${channel.workspaceId ?? "none"}`;
    return [head, ...recipientLines(channel)].join("\n");
  });
  return `Channels (${channels.length}):\n${lines.join("\n")}`;
}

export function listChannelSummaries(deps: ChannelActionDeps = channelActionDeps): TextResult<ListChannelsDetails> {
  try {
    const channels = deps.listChannels().map((channel) => summarizeChannel(channel, deps));
    return result(channelsText(channels), { capability: "list_channels", channels, count: channels.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const empty: ListChannelsDetails = { capability: "list_channels", channels: [], count: 0 };
    return failure(empty, "internal", message);
  }
}

export interface SendWechatMessageParams {
  channelId?: string;
  recipientId?: string;
  text?: string;
}

function invalidRecipient(recipientId: string): string | null {
  if (!recipientId) return "recipientId is required: use one returned by list_channels.";
  if (!recipientId.endsWith(WECHAT_USER_SUFFIX)) {
    return `recipientId must be a WeChat user id ending with ${WECHAT_USER_SUFFIX}; use one returned by list_channels.`;
  }
  return null;
}

function invalidText(text: string): string | null {
  if (!text.trim()) return "text is required: send a non-empty message.";
  if (text.length > MAX_WECHAT_TEXT) {
    return `text is ${text.length} chars; one WeChat message is capped at ${MAX_WECHAT_TEXT} chars. Split it into shorter messages.`;
  }
  return null;
}

export async function sendWechatMessage(
  params: SendWechatMessageParams,
  deps: ChannelActionDeps = channelActionDeps,
  sessionId = "",
): Promise<TextResult<SendWechatMessageDetails>> {
  if (isInsideAgentHost()) return await sendWechatMessageThroughMother(params, sessionId);
  return await sendWechatMessageLocally(params, deps);
}

export async function sendWechatMessageLocally(
  params: SendWechatMessageParams,
  deps: ChannelActionDeps = channelActionDeps,
): Promise<TextResult<SendWechatMessageDetails>> {
  const channelId = (params.channelId ?? "").trim();
  const recipientId = (params.recipientId ?? "").trim();
  const text = params.text ?? "";
  const base: SendWechatMessageDetails = {
    capability: "send_wechat_message",
    channelId,
    recipientId,
    textLength: text.length,
    sent: false,
  };

  if (!channelId) return failure(base, "validation", "channelId is required: use one returned by list_channels.");
  const recipientProblem = invalidRecipient(recipientId);
  if (recipientProblem) return failure(base, "validation", recipientProblem);
  const textProblem = invalidText(text);
  if (textProblem) return failure(base, "validation", textProblem);

  const channel = deps.getChannel(channelId);
  if (!channel) return failure(base, "not_found", `channel not found: ${channelId}`);
  if (channel.provider !== "wechat") {
    return failure(base, "validation", `channel "${channel.name}" is not a WeChat channel`);
  }
  if (channel.status !== "connected") {
    return failure(
      base,
      "channel_not_connected",
      `channel "${channel.name}" is ${channel.status}; reconnect it in the channels panel before sending`,
    );
  }
  const account = deps.loadAccount(channelId);
  if (!account) {
    return failure(base, "no_credentials", `channel "${channel.name}" has no credentials; please re-scan to connect`);
  }

  try {
    const response = await deps.sendText({
      baseUrl: account.baseUrl,
      token: account.token,
      to: recipientId,
      text,
      clientId: deps.newClientId(),
    });
    if (response.ret !== undefined && response.ret !== 0) {
      const message = response.errmsg || `WeChat send failed (ret=${response.ret})`;
      if (response.ret === 401 || TOKEN_REJECTED.test(message)) deps.markExpired(channelId);
      return failure(base, "send_failed", message);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (TOKEN_REJECTED.test(message)) deps.markExpired(channelId);
    return failure(base, "send_failed", message);
  }

  deps.recordSent(channelId, recipientId, text);
  return result(`Sent to ${recipientId} through channel "${channel.name}" (${text.length} chars).`, {
    ...base,
    sent: true,
  });
}

async function sendWechatMessageThroughMother(
  params: SendWechatMessageParams,
  sessionId: string,
): Promise<TextResult<SendWechatMessageDetails>> {
  const command: AgentHostActionCommand = {
    kind: "action",
    sessionId,
    action: "send_wechat_message",
    channelId: (params.channelId ?? "").trim(),
    recipientId: (params.recipientId ?? "").trim(),
    text: params.text ?? "",
  };
  const answer = (await askMother(command)) as AgentHostWechatSendResult | null;
  if (!answer) throw new Error("The mother process did not answer the WeChat send");
  return result(answer.text, answer.details as SendWechatMessageDetails);
}
