"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { ChannelRecord } from "@/lib/shared/channels/types";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";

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

const rowStyle = { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "6px 12px", fontSize: 12 } as const;
const labelStyle = { color: "var(--text-muted)" } as const;
const valueStyle = { color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

export function ChannelExecutionConfig({
  channel,
  modelMeta,
  workspace,
}: {
  channel: ChannelRecord;
  modelMeta: SchedulerModelMeta | null;
  workspace: ReactNode;
}) {
  const { t } = useI18n();
  const defaultModelName = modelName(modelMeta, modelMeta?.defaultModel ?? null);
  const followingDefault = defaultModelName
    ? t("channels.configDefault", { model: defaultModelName })
    : t("channels.configDefaultUnknown");
  const pickedModel = modelName(
    modelMeta,
    channel.modelProvider && channel.modelId
      ? { provider: channel.modelProvider, modelId: channel.modelId }
      : null,
  );
  const tools =
    channel.toolNames === "all" ? t("channels.toolsAll") : channel.toolNames.join(", ");
  const sandbox =
    channel.sandboxPolicy.mode === "full-access"
      ? t("channels.sandboxFullAccess")
      : t("channels.sandboxAutoDeny");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={labelStyle}>{t("channels.executionConfig")}</span>
      <div style={rowStyle}>
        <span style={labelStyle}>{t("channels.configWorkspace")}</span>
        <div style={{ minWidth: 0 }}>{workspace}</div>
        <span style={labelStyle}>{t("channels.configModel")}</span>
        <span style={valueStyle}>{pickedModel ?? followingDefault}</span>
        <span style={labelStyle}>{t("channels.configThinking")}</span>
        <span style={valueStyle}>{channel.thinkingLevel ?? followingDefault}</span>
        <span style={labelStyle}>{t("channels.configSandbox")}</span>
        <span style={valueStyle}>{sandbox}</span>
        <span style={labelStyle}>{t("channels.configTools")}</span>
        <span style={valueStyle}>{tools}</span>
      </div>
    </div>
  );
}
