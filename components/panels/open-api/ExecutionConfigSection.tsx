"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { listToolsForCwd } from "@/lib/client/agent-client";
import { fetchSchedulerModelMeta } from "@/lib/client/scheduler-io";
import { configFromDraft, draftFromConfig } from "@/lib/client/open-api-execution-draft";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import type { ToolInfo } from "@/lib/shared/types";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import {
  ExecutionModelSelect,
  ExecutionSandboxPolicySelect,
  ExecutionThinkingSelect,
  ExecutionToolsSelect,
} from "@/components/execution-config/ExecutionConfigControls";

export function ExecutionConfigSection({
  cwd,
  config,
  onChange,
}: {
  cwd: string;
  config: OpenApiExecutionConfig;
  onChange: (config: OpenApiExecutionConfig) => void;
}) {
  const { t } = useI18n();
  const [meta, setMeta] = useState<SchedulerModelMeta | null>(null);
  const [availableTools, setAvailableTools] = useState<ToolInfo[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [customExpanded, setCustomExpanded] = useState(false);
  const [reloadId, setReloadId] = useState(0);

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

  const draft = draftFromConfig(config);
  const update = (partial: Partial<typeof draft>) => {
    onChange(configFromDraft({ ...draft, ...partial }));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ExecutionModelSelect
        value={draft.execution}
        meta={meta}
        onChange={(change) =>
          update({
            execution: {
              ...draft.execution,
              provider: change.provider,
              modelId: change.modelId,
              ...(change.thinkingLevel !== undefined ? { thinkingLevel: change.thinkingLevel } : {}),
            },
          })
        }
      />
      <ExecutionThinkingSelect
        value={draft.execution}
        meta={meta}
        onChange={(level) => update({ execution: { ...draft.execution, thinkingLevel: level } })}
      />
      <ExecutionToolsSelect
        toolSelection={draft.toolSelection}
        availableTools={availableTools}
        toolsLoading={toolsLoading}
        toolsError={toolsError}
        customExpanded={customExpanded}
        onToggleCustomExpanded={() => setCustomExpanded((value) => !value)}
        onRetry={async () => {
          setReloadId((id) => id + 1);
        }}
        onChange={(selection) => update({ toolSelection: selection })}
      />
      <ExecutionSandboxPolicySelect
        value={draft.sandboxPolicy}
        onChange={(sandboxPolicy) => update({ sandboxPolicy })}
      />
    </div>
  );
}
