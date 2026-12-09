import {
  channelSandboxEquals,
  CHANNEL_SANDBOX_OPTIONS,
  type ChannelExecutionConfig,
} from "./channel-execution-config";
import type { SandboxPolicy } from "./sandbox-policy";
import type { ToolSelection } from "./types";

const FOLLOW_DEFAULT = "跟随默认";
const UNSET_WORKSPACE = "未设置";
const ALL_TOOLS = "全部工具";

const SANDBOX_SUMMARY: Record<string, string> = {
  "full-access/never": "完全访问",
  "workspace-write/never": "自动拒绝危险动作",
};

function modelText(provider: string | null, modelId: string | null): string {
  return provider && modelId ? `${provider}/${modelId}` : FOLLOW_DEFAULT;
}

function thinkingText(level: string | null): string {
  return level ?? FOLLOW_DEFAULT;
}

function toolText(selection: ToolSelection): string {
  return selection === "all" ? ALL_TOOLS : `[${selection.join(", ")}]`;
}

function sandboxText(policy: SandboxPolicy): string {
  const known = CHANNEL_SANDBOX_OPTIONS.find((option) => channelSandboxEquals(option.value, policy));
  return known ? SANDBOX_SUMMARY[`${policy.mode}/${policy.approval}`] ?? policy.mode : `${policy.mode}/${policy.approval}`;
}

function sameTools(a: ToolSelection, b: ToolSelection): boolean {
  if (a === "all" || b === "all") return a === b;
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

function line(label: string, before: string, after: string): string | null {
  return before === after ? null : `${label}：${before} → ${after}`;
}

export function channelExecutionChangeSummary(
  before: ChannelExecutionConfig,
  after: ChannelExecutionConfig,
): string | null {
  const lines = [
    line(
      "工作目录",
      before.workspaceId ?? UNSET_WORKSPACE,
      after.workspaceId ?? UNSET_WORKSPACE,
    ),
    line(
      "模型",
      modelText(before.modelProvider, before.modelId),
      modelText(after.modelProvider, after.modelId),
    ),
    line("推理强度", thinkingText(before.thinkingLevel), thinkingText(after.thinkingLevel)),
    sameTools(before.toolNames, after.toolNames)
      ? null
      : `工具集：${toolText(before.toolNames)} → ${toolText(after.toolNames)}`,
    line("沙箱", sandboxText(before.sandboxPolicy), sandboxText(after.sandboxPolicy)),
  ].filter((entry): entry is string => entry !== null);

  return lines.length > 0 ? lines.join("；") : null;
}
