"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { listToolsForCwd } from "@/lib/client/agent-client";
import { fetchSchedulerModelMeta } from "@/lib/client/scheduler-io";
import {
  ExecutionForegroundPermissionModeSelect,
  ExecutionModelWhitelistSelect,
  ExecutionThinkingSelect,
  ExecutionToolsSelect,
} from "@/components/execution-config/ExecutionConfigControls";
import { accentButtonStyle } from "@/components/scheduler/styles";
import { h5ConfigProblem, type H5Config } from "@/lib/shared/h5-config";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import type { ToolInfo, ToolSelection } from "@/lib/shared/types";

export function H5ConfigSection({
  cwd,
  config,
  busy,
  configError,
  onChange,
  onSave,
}: {
  cwd: string;
  config: H5Config;
  busy: boolean;
  configError: string | null;
  onChange: (config: H5Config) => void;
  onSave: (config: H5Config) => void;
}) {
  const { t } = useI18n();
  const [meta, setMeta] = useState<SchedulerModelMeta | null>(null);
  const [availableTools, setAvailableTools] = useState<ToolInfo[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [customExpanded, setCustomExpanded] = useState(false);
  const [reloadId, setReloadId] = useState(0);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchSchedulerModelMeta()
      .then((data) => {
        if (!cancelled) setMeta(data);
      })
      .catch(() => {
        if (!cancelled) setMeta(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setToolsLoading(true);
    setToolsError(null);
    listToolsForCwd(cwd)
      .then((tools) => {
        if (!cancelled) setAvailableTools(tools);
      })
      .catch((error) => {
        if (!cancelled) setToolsError(error instanceof Error ? error.message : t("Failed to load tools"));
      })
      .finally(() => {
        if (!cancelled) setToolsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, reloadId, t]);

  const problem = h5ConfigProblem(config);
  const anchor = config.allowedModels?.[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ExecutionModelWhitelistSelect
        allowed={config.allowedModels}
        meta={meta}
        error={attempted && problem === "allowedModels" ? t("Select at least one model, or allow all") : null}
        onChange={(allowedModels) => onChange({ ...config, allowedModels })}
      />
      <ExecutionToolsSelect
        toolSelection={config.toolNames}
        availableTools={availableTools}
        toolsLoading={toolsLoading}
        toolsError={toolsError}
        customExpanded={customExpanded}
        onToggleCustomExpanded={() => setCustomExpanded((value) => !value)}
        onRetry={async () => {
          setReloadId((id) => id + 1);
        }}
        error={attempted && problem === "toolNames" ? t("Select at least one tool") : null}
        onChange={(selection: ToolSelection) =>
          onChange({
            ...config,
            toolNames: selection === "all" ? availableTools.map((tool) => tool.name) : selection,
          })
        }
      />
      <ExecutionForegroundPermissionModeSelect
        value={config.permissionMode}
        onChange={(permissionMode) => onChange({ ...config, permissionMode })}
      />
      <ExecutionThinkingSelect
        value={{
          provider: anchor?.provider ?? null,
          modelId: anchor?.modelId ?? null,
          thinkingLevel: config.thinkingLevel,
        }}
        meta={meta}
        onChange={(level) => onChange({ ...config, thinkingLevel: level })}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (problem) {
              setAttempted(true);
              return;
            }
            onSave(config);
          }}
          style={accentButtonStyle(busy)}
        >
          {busy ? t("Saving...") : t("Save H5 config")}
        </button>
        {configError && <span style={{ color: "var(--error)", fontSize: 12 }}>{t(configError)}</span>}
      </div>
    </div>
  );
}
