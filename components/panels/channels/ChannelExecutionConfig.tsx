"use client";

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  ExecutionFieldShell,
  ExecutionModelSelect,
  ExecutionSandboxPolicySelect,
  ExecutionThinkingSelect,
  ExecutionToolsSelect,
} from "@/components/execution-config/ExecutionConfigControls";
import type { ChannelExecutionPatch } from "@/lib/client/channels-io";
import { sameSandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ChannelRecord } from "@/lib/shared/channels/types";
import {
  CHANNEL_SANDBOX_OPTIONS,
  channelExecutionConfigOf,
  normalizeChannelExecutionConfig,
  type ChannelExecutionAvailability,
  type ChannelExecutionConfigNote,
} from "@/lib/shared/channel-execution-config";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import type { ToolInfo } from "@/lib/shared/types";
import { ChannelWorkspacePicker } from "./ChannelWorkspacePicker";

function modelName(
  meta: SchedulerModelMeta | null,
  model: { provider: string; modelId: string } | null,
): string | null {
  if (!model) return null;
  const found = meta?.modelList.find(
    (entry) => entry.provider === model.provider && entry.id === model.modelId,
  );
  return found?.name ?? model.modelId;
}

export function ChannelExecutionConfig({
  channel,
  modelMeta,
  availableTools,
  toolsLoading,
  toolsError,
  workspaceCwds,
  workspaceBroken = false,
  onRetryTools,
  onChange,
}: {
  channel: ChannelRecord;
  modelMeta: SchedulerModelMeta | null;
  availableTools: ToolInfo[];
  toolsLoading: boolean;
  toolsError: string | null;
  workspaceCwds: readonly string[];
  workspaceBroken?: boolean;
  onRetryTools: () => void;
  onChange: (patch: ChannelExecutionPatch) => void;
}) {
  const { t } = useI18n();
  const [customExpanded, setCustomExpanded] = useState(false);
  const defaultModelName = modelName(modelMeta, modelMeta?.defaultModel ?? null);
  const followingDefault = defaultModelName
    ? t("channels.configDefault", { model: defaultModelName })
    : t("channels.configDefaultUnknown");
  const availability: ChannelExecutionAvailability = {
    ...(modelMeta
      ? {
          models: modelMeta.modelList.map(({ provider, id }) => ({ provider, id })),
          thinkingLevels: modelMeta.thinkingLevels,
          defaultModel: modelMeta.defaultModel,
        }
      : {}),
    ...(!toolsLoading && !toolsError ? { toolNames: availableTools.map((tool) => tool.name) } : {}),
  };
  const { effective, notes } = normalizeChannelExecutionConfig(channelExecutionConfigOf(channel), availability);
  const sandboxLabel = (policy: typeof effective.sandboxPolicy) =>
    t(
      CHANNEL_SANDBOX_OPTIONS.find((option) => sameSandboxPolicy(option.value, policy))?.labelKey ??
        "channels.sandboxAutoDeny",
    );
  const usedLabel = (note: ChannelExecutionConfigNote): string => {
    if (note.field === "model") return defaultModelName ?? note.used ?? t("channels.configDefaultUnknown");
    if (note.field === "thinkingLevel") return note.used || t("channels.configDefaultUnknown");
    if (note.field === "toolNames") return note.used || t("No tools");
    return sandboxLabel(effective.sandboxPolicy);
  };
  const hints = new Map(notes.map((note) => [note.field, t("channels.configInvalid", { value: usedLabel(note) })]));
  const model = {
    provider: channel.modelProvider,
    modelId: channel.modelId,
    thinkingLevel: channel.thinkingLevel,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ExecutionFieldShell label={t("channels.configWorkspace")}>
        <ChannelWorkspacePicker
          value={channel.workspaceId}
          options={workspaceCwds}
          broken={workspaceBroken}
          onPick={(workspaceId) => onChange({ workspaceId })}
        />
      </ExecutionFieldShell>
      <ExecutionModelSelect
        value={model}
        meta={modelMeta}
        emptyLabel={followingDefault}
        hint={hints.get("model")}
        onChange={(change) =>
          onChange({
            modelProvider: change.provider,
            modelId: change.modelId,
            ...(change.thinkingLevel ? { thinkingLevel: change.thinkingLevel } : {}),
          })
        }
      />
      <ExecutionThinkingSelect
        value={model}
        meta={modelMeta}
        emptyLabel={followingDefault}
        hint={hints.get("thinkingLevel")}
        onChange={(thinkingLevel) => onChange({ thinkingLevel })}
      />
      <ExecutionSandboxPolicySelect
        value={channel.sandboxPolicy}
        options={CHANNEL_SANDBOX_OPTIONS}
        hint={hints.get("sandboxPolicy")}
        onChange={(sandboxPolicy) => onChange({ sandboxPolicy })}
      />
      <ExecutionToolsSelect
        toolSelection={channel.toolNames}
        availableTools={availableTools}
        toolsLoading={toolsLoading}
        toolsError={toolsError}
        customExpanded={customExpanded}
        onToggleCustomExpanded={() => setCustomExpanded((value) => !value)}
        onRetry={async () => onRetryTools()}
        hint={hints.get("toolNames")}
        onChange={(toolNames) => onChange({ toolNames })}
      />
    </div>
  );
}
