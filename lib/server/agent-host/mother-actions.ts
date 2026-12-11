import {
  AGENT_HOST_MOTHER_SIDE_ACTIONS,
  type AgentHostActionCommand,
  type AgentHostCommandFrame,
  type AgentHostWechatSendResult,
} from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import type { ChannelActionDeps } from "../self-tools/channel-actions";
import type { AgentHostLink } from "./link";

const log = createLogger("agent-host-mother-actions");

const MOTHER_SIDE_ACTIONS: ReadonlySet<string> = new Set(AGENT_HOST_MOTHER_SIDE_ACTIONS);

export interface AgentHostMotherActionDeps {
  channels?: ChannelActionDeps;
}

function isMotherSideAction(command: AgentHostActionCommand): boolean {
  return MOTHER_SIDE_ACTIONS.has(command.action);
}

async function runWechatSend(
  action: AgentHostActionCommand,
  deps: AgentHostMotherActionDeps,
): Promise<AgentHostWechatSendResult> {
  if (action.action !== "send_wechat_message") throw new Error(`Not a WeChat send: ${action.action}`);
  const channels = await import("../self-tools/channel-actions");
  const result = await channels.sendWechatMessageLocally(
    { channelId: action.channelId, recipientId: action.recipientId, text: action.text },
    deps.channels ?? channels.channelActionDeps,
  );
  return { text: result.content[0]?.text ?? "", details: result.details };
}

export function installMotherActionHandlers(
  link: AgentHostLink,
  deps: AgentHostMotherActionDeps = {},
): () => void {
  return link.onFrame((frame) => {
    switch (frame.type) {
      case "command": {
        if (frame.command.kind !== "action") return;
        const command = frame.command;
        if (!isMotherSideAction(command)) return;
        void handle(link, frame, command, deps);
        return;
      }
      case "event":
      case "global_status":
      case "host_status":
      case "response":
        return;
      default: {
        const exhaustive: never = frame;
        return exhaustive;
      }
    }
  });
}

async function handle(
  link: AgentHostLink,
  frame: AgentHostCommandFrame,
  command: AgentHostActionCommand,
  deps: AgentHostMotherActionDeps,
): Promise<void> {
  try {
    const result = await runWechatSend(command, deps);
    link.send({ type: "response", id: frame.id, ok: true, result });
  } catch (error) {
    log.warn("an action asked of the mother process failed", {
      action: command.action,
      error: String(error),
    });
    link.send({
      type: "response",
      id: frame.id,
      ok: false,
      error: { code: "internal", message: error instanceof Error ? error.message : String(error) },
    });
  }
}
