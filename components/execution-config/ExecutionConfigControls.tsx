"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";
import { AnimatedPopover } from "@/components/ui/AnimatedPopover";
import { ProviderIcon, ProviderGearIcon, resolveProviderIcon } from "@/components/ui/icons";
import { ModelPickerModal } from "@/components/chat/ModelPickerModal";
import { SandboxPolicySelect, type SandboxPolicyOption } from "@/components/sandbox/SandboxPolicySelect";
import { ToolsPickerModal } from "@/components/chat/ToolsPickerModal";
import {
  pickClosestAvailableThinkingLevel,
  THINKING_LEVEL_ORDER,
  type ThinkingLevelOption,
} from "@/lib/shared/thinking-level-utils";
import { expandToolPatterns } from "@/lib/shared/tool-selection";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import type { ToolInfo, ToolSelection } from "@/lib/shared/types";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ModelRef } from "@/lib/shared/h5-config";
import { CheckIcon, LightbulbIcon, PuzzleIcon } from "@/components/ui/icons";
import { fieldErrorStyle, fieldHintStyle, fieldLabelStyle } from "@/components/scheduler/styles";

export function pillTriggerStyle(open: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 6,
    width: "100%",
    height: 32,
    padding: "0 10px",
    boxSizing: "border-box",
    background: open ? "var(--bg-hover)" : "none",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md)",
    color: "var(--text-muted)",
    cursor: "pointer",
    fontSize: 13,
    fontFamily: "inherit",
    transition: "background var(--dur-base) var(--ease-standard), color var(--dur-base) var(--ease-standard)",
    overflow: "hidden",
  };
}

export const dropdownPanelStyle: CSSProperties = {
  position: "absolute",
  top: "calc(100% + 6px)",
  left: 0,
  right: 0,
  zIndex: 1100,
  background: "var(--bg)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-md)",
  boxShadow: "var(--elevation-prominent)",
};

export function dropdownOptionStyle(active: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "7px 12px",
    background: active ? "var(--bg-selected)" : "none",
    border: "none",
    color: active ? "var(--text)" : "var(--text-muted)",
    cursor: "pointer",
    fontSize: 13,
    textAlign: "left",
    fontWeight: active ? 600 : 400,
    whiteSpace: "nowrap",
    fontFamily: "inherit",
  };
}

export function useDropdown() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  return { open, setOpen, rootRef };
}

export interface ExecutionModelValue {
  provider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
}

export interface ExecutionModelChange {
  provider: string;
  modelId: string;
  thinkingLevel?: ThinkingLevelOption;
}

function CheckOrGap({ active }: { active: boolean }) {
  return active ? (
    <CheckIcon size={10} stroke="var(--accent)" style={{ flexShrink: 0 }} />
  ) : (
    <span style={{ width: 10, flexShrink: 0 }} />
  );
}

const THINKING_COLOR: Record<ThinkingLevelOption, string> = {
  off: "#94a3b8",
  minimal: "#38bdf8",
  low: "#3b82f6",
  medium: "#8b5cf6",
  high: "#f97316",
  xhigh: "#ef4444",
  max: "#b91c1c",
};

export interface ExecutionFieldShellProps {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}

export function ExecutionFieldShell({ label, hint, error, children }: ExecutionFieldShellProps) {
  return (
    <div>
      <div style={fieldLabelStyle}>{label}</div>
      {children}
      {error && (
        <div data-field-error="true" style={fieldErrorStyle}>
          {error}
        </div>
      )}
      {!error && hint && <div style={fieldHintStyle}>{hint}</div>}
    </div>
  );
}

export function ExecutionModelSelect({
  value,
  meta,
  error,
  hint,
  emptyLabel,
  onChange,
}: {
  value: ExecutionModelValue;
  meta: SchedulerModelMeta | null;
  error?: string | null;
  hint?: string;
  emptyLabel?: string;
  onChange: (change: ExecutionModelChange) => void;
}) {
  const { t } = useI18n();
  const options = meta?.modelList ?? [];
  const modelIcons = meta?.modelIcons;
  const isUnselected = !value.provider || !value.modelId;
  const current = options.find((o) => o.provider === value.provider && o.id === value.modelId);
  const pickerModel = useMemo(
    () =>
      isUnselected || !value.provider || !value.modelId ? null : { provider: value.provider, modelId: value.modelId },
    [isUnselected, value.provider, value.modelId],
  );
  const [open, setOpen] = useState(false);
  const triggerIconId = resolveProviderIcon(current?.provider, current?.id, modelIcons);

  return (
    <ExecutionFieldShell label={t("Model")} error={error} hint={hint}>
      <div style={{ position: "relative" }}>
        <button type="button" onClick={() => setOpen(true)} style={pillTriggerStyle(open)}>
          <ProviderIcon id={triggerIconId ?? ""} size={12} fallback={<ProviderGearIcon size={11} />} />
          <span
            style={{
              flex: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              textAlign: "left",
              minWidth: 0,
            }}
          >
            {isUnselected
              ? (emptyLabel ?? t("Select a model"))
              : (current?.name ?? `${value.provider}/${value.modelId}`)}
          </span>
        </button>
        <ModelPickerModal
          open={open}
          model={pickerModel}
          modelIcons={modelIcons}
          modelList={options}
          onModelChange={(provider, modelId) => {
            const change: ExecutionModelChange = { provider, modelId };
            const nextAvailable = meta?.thinkingLevels[`${provider}:${modelId}`] ?? null;
            const currentLevel = value.thinkingLevel;
            if (currentLevel && (THINKING_LEVEL_ORDER as readonly string[]).includes(currentLevel)) {
              const nextLevel = pickClosestAvailableThinkingLevel(currentLevel as ThinkingLevelOption, nextAvailable);
              if (nextLevel !== currentLevel) change.thinkingLevel = nextLevel;
            }
            onChange(change);
          }}
          onClose={() => setOpen(false)}
        />
      </div>
    </ExecutionFieldShell>
  );
}

export function ExecutionThinkingSelect({
  value,
  meta,
  error,
  hint,
  emptyLabel,
  onChange,
}: {
  value: ExecutionModelValue;
  meta: SchedulerModelMeta | null;
  error?: string | null;
  hint?: string;
  emptyLabel?: string;
  onChange: (level: string) => void;
}) {
  const { t } = useI18n();
  const key = value.provider && value.modelId ? `${value.provider}:${value.modelId}` : null;
  const available = key ? meta?.thinkingLevels[key] : undefined;
  const levelMap = key ? meta?.thinkingLevelMaps[key] : undefined;
  const current = value.thinkingLevel ? (value.thinkingLevel as ThinkingLevelOption) : null;
  const { open, setOpen, rootRef } = useDropdown();
  const currentMapped = current && levelMap ? levelMap[current] : undefined;
  const displayLabel = current
    ? currentMapped != null && currentMapped !== current
      ? currentMapped
      : current
    : (emptyLabel ?? t("Select a thinking level"));

  return (
    <ExecutionFieldShell label={t("Thinking level")} error={error} hint={hint}>
      <div ref={rootRef} style={{ position: "relative" }}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          style={{
            ...pillTriggerStyle(open),
            color: current ? THINKING_COLOR[current] : "var(--text-muted)",
            fontFamily: "var(--font-mono)",
            fontWeight: 500,
          }}
        >
          <LightbulbIcon size={11} style={{ flexShrink: 0 }} />
          <span
            style={{
              flex: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              textAlign: "left",
              minWidth: 0,
            }}
          >
            {displayLabel}
          </span>
        </button>
        <AnimatedPopover open={open} style={dropdownPanelStyle} maxHeight={320}>
          {THINKING_LEVEL_ORDER.filter((lvl) => (available ? available.includes(lvl) : true)).map((lvl) => {
            const active = current === lvl;
            const mappedVal = levelMap ? levelMap[lvl] : undefined;
            const label = mappedVal != null && mappedVal !== lvl ? mappedVal : lvl;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => {
                  onChange(lvl);
                  setOpen(false);
                }}
                style={dropdownOptionStyle(active)}
              >
                <CheckOrGap active={active} />
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "var(--radius-circle)",
                    background: THINKING_COLOR[lvl],
                    flexShrink: 0,
                  }}
                />
                <span style={{ flex: 1 }}>{label}</span>
                {mappedVal != null && mappedVal !== lvl && (
                  <span style={{ fontSize: 12, color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>
                    ({lvl})
                  </span>
                )}
              </button>
            );
          })}
        </AnimatedPopover>
      </div>
    </ExecutionFieldShell>
  );
}

export function ExecutionToolsSelect({
  toolSelection,
  availableTools,
  toolsLoading,
  toolsError,
  customExpanded,
  onToggleCustomExpanded,
  onRetry,
  onChange,
  error,
  hint,
}: {
  toolSelection: ToolSelection;
  availableTools: ToolInfo[];
  toolsLoading: boolean;
  toolsError: string | null;
  customExpanded: boolean;
  onToggleCustomExpanded: () => void;
  onRetry: () => Promise<void>;
  onChange: (selection: ToolSelection) => void;
  error?: string | null;
  hint?: string;
}) {
  const { t } = useI18n();
  const { open, setOpen, rootRef } = useDropdown();
  const toolNames = availableTools.map((tool) => tool.name);
  const selectedCount =
    toolSelection === "all" ? availableTools.length : expandToolPatterns(toolSelection, toolNames).length;
  const triggerLabel =
    toolSelection === "all"
      ? t("All tools")
      : toolSelection.length === 0
        ? t("No tools")
        : t("Custom selection ({count}/{total})", { count: selectedCount, total: availableTools.length });

  return (
    <ExecutionFieldShell label={t("Tool set")} error={error} hint={hint}>
      <div ref={rootRef} style={{ position: "relative" }}>
        <button type="button" onClick={() => setOpen((v) => !v)} style={pillTriggerStyle(open)}>
          <PuzzleIcon size={11} style={{ flexShrink: 0 }} />
          <span
            style={{
              flex: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              textAlign: "left",
              minWidth: 0,
            }}
          >
            {triggerLabel}
          </span>
        </button>
        <ToolsPickerModal
          open={open}
          toolSelection={toolSelection}
          availableTools={availableTools}
          toolsLoading={toolsLoading}
          toolsError={toolsError}
          customExpanded={customExpanded}
          onToggleTool={onChange}
          onToggleCustomExpanded={onToggleCustomExpanded}
          onRetryEnsureTools={onRetry}
          onClose={() => setOpen(false)}
        />
      </div>
    </ExecutionFieldShell>
  );
}

export function ExecutionSandboxPolicySelect({
  value,
  options,
  hint,
  onChange,
}: {
  value: SandboxPolicy;
  options?: readonly SandboxPolicyOption[];
  hint?: string;
  onChange: (policy: SandboxPolicy) => void;
}) {
  const { t } = useI18n();
  return (
    <ExecutionFieldShell label={t("Sandbox mode")} hint={hint}>
      <SandboxPolicySelect variant="field" value={value} options={options} onChange={onChange} />
    </ExecutionFieldShell>
  );
}

export function ExecutionModelWhitelistSelect({
  allowed,
  meta,
  error,
  onChange,
}: {
  allowed: ModelRef[] | null;
  meta: SchedulerModelMeta | null;
  error?: string | null;
  onChange: (allowed: ModelRef[] | null) => void;
}) {
  const { t } = useI18n();
  const { open, setOpen, rootRef } = useDropdown();
  const options = meta?.modelList ?? [];
  const selectedKeys = allowed === null ? null : new Set(allowed.map((model) => `${model.provider}:${model.modelId}`));
  const label =
    allowed === null
      ? t("All models")
      : allowed.length === 0
        ? t("No models")
        : t("Custom selection ({count}/{total})", { count: allowed.length, total: options.length });

  const toggleModel = (provider: string, modelId: string) => {
    const current = allowed ?? options.map((option) => ({ provider: option.provider, modelId: option.id }));
    const key = `${provider}:${modelId}`;
    const exists = current.some((model) => `${model.provider}:${model.modelId}` === key);
    onChange(
      exists
        ? current.filter((model) => `${model.provider}:${model.modelId}` !== key)
        : [...current, { provider, modelId }],
    );
  };

  return (
    <ExecutionFieldShell label={t("Model whitelist")} error={error}>
      <div ref={rootRef} style={{ position: "relative" }}>
        <button type="button" onClick={() => setOpen((v) => !v)} style={pillTriggerStyle(open)}>
          <span
            style={{
              flex: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              textAlign: "left",
              minWidth: 0,
            }}
          >
            {label}
          </span>
        </button>
        <AnimatedPopover open={open} style={dropdownPanelStyle} maxHeight={320}>
          <button type="button" onClick={() => onChange(null)} style={dropdownOptionStyle(allowed === null)}>
            <CheckOrGap active={allowed === null} />
            <span style={{ flex: 1 }}>{t("All models")}</span>
          </button>
          {options.map((option) => {
            const key = `${option.provider}:${option.id}`;
            const active = selectedKeys === null || selectedKeys.has(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggleModel(option.provider, option.id)}
                style={dropdownOptionStyle(active)}
              >
                <CheckOrGap active={active} />
                <ProviderIcon
                  id={resolveProviderIcon(option.provider, option.id, meta?.modelIcons) ?? ""}
                  size={12}
                  fallback={<ProviderGearIcon size={11} />}
                />
                <span style={{ flex: 1 }}>{option.name}</span>
              </button>
            );
          })}
        </AnimatedPopover>
      </div>
    </ExecutionFieldShell>
  );
}
