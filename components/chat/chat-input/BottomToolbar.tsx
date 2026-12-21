"use client";

import { useMemo, useState } from "react";
import { Tooltip } from "../../ui/Tooltip";
import { ComposerPicker } from "../ComposerPicker";
import { ContextUsageBar } from "../ContextUsageBar";
import { CwdPicker } from "../../sessions/CwdPicker";
import { CwdProjectIcon } from "../../files/CwdProjectIcon";
import { ProviderIcon, ProviderGearIcon, resolveProviderIcon } from "../../ui/ProviderIcon";
import { ModelPickerModal } from "../ModelPickerModal";
import {
  ThinkingPicker,
  THINKING_LEVEL_COLOR,
  ThinkingIcon,
  availableThinkingLevelsOf,
  nextThinkingLevel,
  type ThinkingLevel,
} from "../ThinkingPicker";
import { MoreMenu, type CollapsedMenuEntry } from "../MoreMenu";
import { VoiceInputButton } from "./VoiceInputButton";
import type { VoiceInputPhase } from "@/lib/shared/voice-input";
import { chatInputMetrics } from "./metrics";
import { useToolbarLayout } from "./hooks/useToolbarLayout";
import { NewSessionNotifyPicker } from "../chat-window/NewSessionNotifyPicker";
import { SandboxPolicySelect } from "../../sandbox/SandboxPolicySelect";
import { DEFAULT_SANDBOX_POLICY, type SandboxMode, type SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ComposerPicker as ComposerPickerStore } from "@/lib/client/composer-picker";
import type { SlashResource } from "@/lib/shared/slash-commands";
import type { ContextUsage, SessionStats } from "@/hooks/sessionUiStore";
import type { ContextComposition } from "@/lib/shared/context-composition";
import styles from "./BottomToolbar.module.css";

type ThinkingLevelOption = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface BottomToolbarProps {
  t: (key: string, params?: Record<string, string | number>) => string;
  isStreaming: boolean;

  attachFiles?: boolean;
  composerPicker: ComposerPickerStore;
  onPickComposerImage: () => void;
  onSelectComposerSkill: (resource: SlashResource) => void;
  onInsertComposerText: (text: string) => void;
  onOpenSkillsPanel?: () => void;
  composerSlashResources: SlashResource[];
  model?: { provider: string; modelId: string } | null;
  modelNames?: Record<string, string>;
  modelIcons?: Record<string, string>;
  modelList?: {
    id: string;
    name: string;
    provider: string;
    reasoning?: boolean;
    input?: string[];
    contextWindow?: number;
    maxTokens?: number;
    cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
  }[];
  onModelChange?: (provider: string, modelId: string) => void;
  cwd?: string | null;
  onCwdChange?: (cwd: string) => void;

  contextUsage: ContextUsage | null;
  contextComposition: ContextComposition | null;
  sessionStats: SessionStats;

  sandboxPolicy?: SandboxPolicy;
  onSandboxModeChange?: (mode: SandboxMode) => void;

  thinkingLevel?: ThinkingLevelOption;
  onThinkingLevelChange?: (level: ThinkingLevelOption) => void;
  availableThinkingLevels?: string[] | null;
  thinkingLevelMap?: Record<string, string | null> | null;

  executionReadOnly?: boolean;

  showNotifyPicker?: boolean;
  notifyChannelId?: string | null;
  onNotifyChannelChange?: (channelId: string | null) => void;

  voiceInput?: {
    phase: VoiceInputPhase;
    elapsedMs: number;
    level: number;
    disabled: boolean;
    onToggle: () => void;
  } | null;
}

export function BottomToolbar(props: BottomToolbarProps) {
  const {
    t,
    isStreaming,
    attachFiles,
    composerPicker,
    onPickComposerImage,
    onSelectComposerSkill,
    onInsertComposerText,
    onOpenSkillsPanel,
    composerSlashResources,
    model,
    modelNames,
    modelIcons,
    modelList,
    onModelChange,
    cwd,
    onCwdChange,
    contextUsage,
    sessionStats,
    contextComposition,
    sandboxPolicy,
    onSandboxModeChange,
    thinkingLevel,
    onThinkingLevelChange,
    availableThinkingLevels,
    thinkingLevelMap,
    executionReadOnly = false,
    showNotifyPicker = false,
    notifyChannelId = null,
    onNotifyChannelChange,
    voiceInput = null,
  } = props;

  const [modelPickerOpen, setModelPickerOpen] = useState(false);

  const modelOptionsEmpty = (modelList?.length ?? 0) === 0 && Object.keys(modelNames ?? {}).length === 0;
  const currentModelName = model
    ? (modelList?.find((m) => m.id === model.modelId && m.provider === model.provider)?.name ??
      modelNames?.[model.modelId] ??
      model.modelId)
    : null;

  const currentModelMeta = model
    ? modelList?.find((m) => m.id === model.modelId && m.provider === model.provider)
    : undefined;
  const formatTokens = (n: number): string =>
    n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)}M` : n >= 1024 ? `${(n / 1024).toFixed(0)}k` : String(n);
  const formatCost = (n: number): string => `$${n.toLocaleString(undefined, { maximumFractionDigits: 3 })}`;

  const modelMetaTooltip = !currentModelMeta ? (
    currentModelName
  ) : (
    <div style={{ display: "grid", gridTemplateColumns: "auto auto", gap: "2px 12px", whiteSpace: "nowrap" }}>
      <span
        style={{ gridColumn: "1 / -1", fontWeight: 600, marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis" }}
      >
        {currentModelMeta.name}
      </span>
      <span style={{ color: "var(--text-dim)" }}>{t("Context window")}</span>
      <span>{currentModelMeta.contextWindow ? `${formatTokens(currentModelMeta.contextWindow)} tokens` : "—"}</span>
      <span style={{ color: "var(--text-dim)" }}>{t("Max output")}</span>
      <span>{currentModelMeta.maxTokens ? `${formatTokens(currentModelMeta.maxTokens)} tokens` : "—"}</span>
      <span style={{ color: "var(--text-dim)" }}>{t("Reasoning / thinking")}</span>
      <span>{currentModelMeta.reasoning ? t("Yes") : t("No")}</span>
      <span style={{ color: "var(--text-dim)" }}>{t("Image input")}</span>
      <span>{currentModelMeta.input?.includes("image") ? t("Yes") : t("No")}</span>
      {currentModelMeta.cost?.input != null && (
        <>
          <span style={{ color: "var(--text-dim)" }}>{t("Cost (per million tokens)")}</span>
          <span>
            {t("Input")} {formatCost(currentModelMeta.cost.input)} · {t("Output")}{" "}
            {formatCost(currentModelMeta.cost.output ?? 0)}
          </span>
        </>
      )}
      <span
        style={{
          gridColumn: "1 / -1",
          marginTop: 2,
          fontFamily: "var(--font-mono)",
          color: "var(--text-dim)",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {currentModelMeta.provider} · {currentModelMeta.id}
      </span>
    </div>
  );

  const currentThinkingLevel: ThinkingLevel = (thinkingLevel ?? "off") as ThinkingLevel;
  const currentThinkingMapped = thinkingLevelMap ? thinkingLevelMap[currentThinkingLevel] : undefined;
  const currentThinkingDisplay =
    currentThinkingMapped != null && currentThinkingMapped !== currentThinkingLevel
      ? currentThinkingMapped
      : currentThinkingLevel;

  const effectivePolicy = sandboxPolicy ?? DEFAULT_SANDBOX_POLICY;

  const { containerRef, layout, width } = useToolbarLayout();

  const showModelName = layout.modelLabelWidth !== null;
  const showCwdName = layout.cwdLabelVisible;
  const compactContext = layout.contextBarCompact;
  const showThinkingLabel = layout.thinkingLabelVisible;
  const thinkingCollapsed = layout.collapsed.includes("thinking");
  const [collapsedCwdOpen, setCollapsedCwdOpen] = useState(false);
  const cwdCollapsed = layout.collapsed.includes("cwd");

  const modelTooltipMaxWidth = width === null ? 420 : Math.max(0, Math.min(420, width - 24));

  const availableLevels = useMemo(() => availableThinkingLevelsOf(availableThinkingLevels), [availableThinkingLevels]);

  const collapsedEntries = useMemo<CollapsedMenuEntry[]>(() => {
    const entries: CollapsedMenuEntry[] = [];
    if (thinkingCollapsed && onThinkingLevelChange) {
      entries.push({
        key: "thinking",
        label: `${t("Thinking level")} · ${currentThinkingDisplay}`,
        icon: (
          <span style={{ display: "flex", color: THINKING_LEVEL_COLOR[currentThinkingLevel] }}>
            <ThinkingIcon />
          </span>
        ),
        onClick: () => {
          const next = nextThinkingLevel(currentThinkingLevel, availableLevels);
          if (next) onThinkingLevelChange(next);
        },
      });
    }
    if (cwdCollapsed && onCwdChange) {
      entries.push({
        key: "cwd",
        label: t("Change project"),
        icon: <CwdProjectIcon cwd={cwd ?? null} size={chatInputMetrics.toolbarIcon} />,
        onClick: () => setCollapsedCwdOpen(true),
      });
    }
    return entries;
  }, [
    thinkingCollapsed,
    cwdCollapsed,
    onThinkingLevelChange,
    onCwdChange,
    t,
    currentThinkingDisplay,
    currentThinkingLevel,
    availableLevels,
    cwd,
  ]);

  return (
    <div
      ref={containerRef}
      data-hit-surface
      style={{ marginTop: chatInputMetrics.toolbarGap, display: "flex", alignItems: "center", gap: layout.buttonGap }}
    >
      <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: chatInputMetrics.groupGap }}>
        {attachFiles !== false && (
          <ComposerPicker
            picker={composerPicker}
            onPickImage={onPickComposerImage}
            cwd={cwd}
            slashResources={composerSlashResources}
            onSelectSkill={onSelectComposerSkill}
            onInsertText={onInsertComposerText}
            onOpenSkillsPanel={onOpenSkillsPanel}
          />
        )}
        {!modelOptionsEmpty && (
          <Tooltip content={modelMetaTooltip} interactive maxWidth={modelTooltipMaxWidth}>
            <span style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
              <button
                type="button"
                data-hit
                onClick={() => setModelPickerOpen(true)}
                disabled={isStreaming}
                aria-label={showModelName ? t("Switch model") : `${t("Switch model")}: ${currentModelName}`}
                className={styles.button}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: showModelName ? "flex-start" : "center",
                  gap: chatInputMetrics.groupGap + 4,
                  padding: showModelName ? chatInputMetrics.labeledPadding : 0,
                  height: chatInputMetrics.toolbarButton,
                  width: showModelName ? undefined : chatInputMetrics.toolbarButton,
                  maxWidth: layout.modelLabelWidth ?? chatInputMetrics.toolbarButton,
                  borderRadius: chatInputMetrics.toolbarRadius,
                  fontSize: chatInputMetrics.font,
                }}
              >
                <ProviderIcon
                  id={resolveProviderIcon(model?.provider, model?.modelId, modelIcons) ?? ""}
                  size={chatInputMetrics.toolbarIcon}
                  fallback={<ProviderGearIcon size={chatInputMetrics.toolbarIcon} />}
                />
                {showModelName && (
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
                    {currentModelName}
                  </span>
                )}
              </button>
            </span>
          </Tooltip>
        )}
        <ModelPickerModal
          open={modelPickerOpen}
          model={model ?? null}
          modelNames={modelNames}
          modelIcons={modelIcons}
          modelList={modelList}
          disabled={isStreaming}
          onModelChange={onModelChange}
          onClose={() => setModelPickerOpen(false)}
        />

        {onCwdChange && (
          <CwdPicker
            cwd={cwd ?? null}
            onCwdChange={onCwdChange}
            disabled={isStreaming}
            dropdownDirection="up"
            iconOnly={!showCwdName}
            hideTrigger={cwdCollapsed}
            open={cwdCollapsed ? collapsedCwdOpen : undefined}
            onOpenChange={setCollapsedCwdOpen}
          />
        )}
      </div>

      <div style={{ flex: 1 }} />

      {contextUsage && (
        <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 4 }}>
          <ContextUsageBar
            contextUsage={contextUsage}
            sessionStats={sessionStats}
            contextComposition={contextComposition}
            compact={compactContext}
          />
        </div>
      )}

      <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 2, marginLeft: "auto" }}>
        {isStreaming && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              height: chatInputMetrics.toolbarButton,
              padding: showThinkingLabel ? chatInputMetrics.toolbarLabelPadding : 0,
              width: showThinkingLabel ? undefined : chatInputMetrics.toolbarButton,
              flexShrink: 0,
              fontSize: chatInputMetrics.font,
              color: THINKING_LEVEL_COLOR[currentThinkingLevel],
              background: "none",
              border: "none",
              borderRadius: chatInputMetrics.toolbarRadius,
              whiteSpace: "nowrap",
              fontFamily: "var(--font-mono)",
            }}
            aria-label={`${t("Thinking level")}: ${currentThinkingDisplay}`}
          >
            <ThinkingIcon />
            {showThinkingLabel && currentThinkingDisplay}
          </span>
        )}
        {!isStreaming && onThinkingLevelChange && !thinkingCollapsed && (
          <ThinkingPicker
            thinkingLevel={thinkingLevel}
            onThinkingLevelChange={onThinkingLevelChange}
            availableThinkingLevels={availableThinkingLevels}
            thinkingLevelMap={thinkingLevelMap}
            labelVisible={showThinkingLabel}
          />
        )}
        {onSandboxModeChange && (
          <SandboxPolicySelect
            value={effectivePolicy}
            modeOnly
            readOnly={executionReadOnly}
            readOnlyReason={executionReadOnly ? t("channels.executionReadOnly") : undefined}
            onChange={(policy) => onSandboxModeChange(policy.mode)}
          />
        )}
        {showNotifyPicker && onNotifyChannelChange && (
          <NewSessionNotifyPicker value={notifyChannelId} onChange={onNotifyChannelChange} />
        )}
        <MoreMenu collapsedItems={collapsedEntries} />
        {voiceInput && (
          <VoiceInputButton
            phase={voiceInput.phase}
            elapsedMs={voiceInput.elapsedMs}
            level={voiceInput.level}
            disabled={voiceInput.disabled}
            size={chatInputMetrics.toolbarButton}
            onClick={voiceInput.onToggle}
          />
        )}
      </div>
    </div>
  );
}
