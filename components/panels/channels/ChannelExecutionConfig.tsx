"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";
import {
  ExecutionFieldShell,
  ExecutionModelSelect,
  ExecutionSandboxPolicySelect,
  ExecutionThinkingSelect,
  ExecutionToolsSelect,
} from "@/components/execution-config/ExecutionConfigControls";
import type { ChannelExecutionPatch } from "@/lib/client/channels-io";
import type { ChannelRecord } from "@/lib/shared/channels/types";
import {
  CHANNEL_SANDBOX_OPTIONS,
  channelExecutionConfigOf,
  channelSandboxEquals,
  normalizeChannelExecutionConfig,
  type ChannelExecutionAvailability,
  type ChannelExecutionConfigNote,
} from "@/lib/shared/channel-execution-config";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import type { ToolInfo } from "@/lib/shared/types";

function shortenPath(path: string, max = 40): string {
  if (path.length <= max) return path;
  return "…" + path.slice(path.length - max + 1);
}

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

const menuStyle = {
  position: "absolute",
  top: "calc(100% + 4px)",
  left: 0,
  right: 0,
  zIndex: 10,
  background: "var(--bg)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
  boxShadow: "var(--elevation-prominent)",
  maxHeight: 240,
  overflowY: "auto",
} as const;

function WorkspaceRow({
  current,
  broken,
  cwds,
  onPick,
}: {
  current: string | null;
  broken: boolean;
  cwds: readonly string[];
  onPick: (cwd: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <ExecutionFieldShell label={t("channels.configWorkspace")}>
      <div ref={rootRef} style={{ position: "relative" }} data-scroll-inset>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label={`${t("channels.configWorkspace")}: ${current ?? t("channels.notSet")}`}
          aria-haspopup="menu"
          aria-expanded={open}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            width: "100%",
            height: 32,
            padding: "0 10px",
            boxSizing: "border-box",
            background: open ? "var(--bg-hover)" : "none",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            color: broken ? "var(--error)" : "var(--text-muted)",
            cursor: "pointer",
            fontSize: 12,
            fontFamily: "var(--font-mono)",
            textAlign: "left",
            overflow: "hidden",
          }}
        >
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {current ? shortenPath(current) : t("channels.notSet")}
            {broken ? ` (${t("channels.workspaceUnavailable")})` : ""}
          </span>
        </button>
        {open && (
          <div data-scroll-inset style={menuStyle}>
            {cwds.length === 0 ? (
              <div style={{ padding: 12, fontSize: 12, color: "var(--text-muted)" }}>{t("channels.noWorkspaces")}</div>
            ) : (
              cwds.map((cwd) => (
                <Tooltip key={cwd} content={cwd}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={cwd === current}
                    onClick={() => {
                      setOpen(false);
                      if (cwd !== current) onPick(cwd);
                    }}
                    style={{
                      display: "block",
                      width: "100%",
                      padding: "6px 10px",
                      background: cwd === current ? "var(--bg-selected)" : "none",
                      border: "none",
                      textAlign: "left",
                      cursor: "pointer",
                      color: cwd === current ? "var(--text)" : "var(--text-muted)",
                      fontSize: 11,
                      fontFamily: "var(--font-mono)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {shortenPath(cwd)}
                  </button>
                </Tooltip>
              ))
            )}
          </div>
        )}
      </div>
    </ExecutionFieldShell>
  );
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
      CHANNEL_SANDBOX_OPTIONS.find((option) => channelSandboxEquals(option.value, policy))?.labelKey ??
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
      <WorkspaceRow
        current={channel.workspaceId}
        broken={workspaceBroken}
        cwds={workspaceCwds}
        onPick={(workspaceId) => onChange({ workspaceId })}
      />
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
