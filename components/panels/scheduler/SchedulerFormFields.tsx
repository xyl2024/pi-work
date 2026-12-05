"use client";

import type { ReactNode } from "react";
import {
  ExecutionFieldShell,
  ExecutionModelSelect,
  ExecutionSandboxPolicySelect,
  ExecutionThinkingSelect,
  ExecutionToolsSelect,
} from "@/components/execution-config/ExecutionConfigControls";
import { inputStyle } from "@/components/scheduler/styles";
import type { SchedulerModelMeta, SchedulerTaskForm } from "@/lib/shared/scheduler";
import type { ToolInfo } from "@/lib/shared/types";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

export function Field({
  label,
  hint,
  error,
  grow = false,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  grow?: boolean;
  children: ReactNode;
}) {
  return (
    <div style={grow ? { flex: "1 0 auto", minHeight: 0, display: "flex", flexDirection: "column" } : undefined}>
      <ExecutionFieldShell label={label} hint={hint} error={error}>
        {children}
      </ExecutionFieldShell>
    </div>
  );
}

export function SchedulerModelSelect({
  form,
  update,
  meta,
  error,
}: {
  form: SchedulerTaskForm;
  update: (partial: Partial<SchedulerTaskForm>) => void;
  meta: SchedulerModelMeta | null;
  error?: string | null;
}) {
  return (
    <ExecutionModelSelect
      value={{ provider: form.provider || null, modelId: form.modelId || null, thinkingLevel: form.thinkingLevel || null }}
      meta={meta}
      error={error}
      onChange={(change) => {
        const partial: Partial<SchedulerTaskForm> = { provider: change.provider, modelId: change.modelId };
        if (change.thinkingLevel !== undefined) partial.thinkingLevel = change.thinkingLevel;
        update(partial);
      }}
    />
  );
}

export function SchedulerThinkingSelect({
  form,
  update,
  meta,
  error,
}: {
  form: SchedulerTaskForm;
  update: (partial: Partial<SchedulerTaskForm>) => void;
  meta: SchedulerModelMeta | null;
  error?: string | null;
}) {
  return (
    <ExecutionThinkingSelect
      value={{
        provider: form.provider || null,
        modelId: form.modelId || null,
        thinkingLevel: form.thinkingLevel || null,
      }}
      meta={meta}
      error={error}
      onChange={(level) => update({ thinkingLevel: level })}
    />
  );
}

export function SchedulerToolsSelect({
  form,
  update,
  availableTools,
  toolsLoading,
  toolsError,
  customExpanded,
  onToggleCustomExpanded,
  onRetry,
}: {
  form: SchedulerTaskForm;
  update: (partial: Partial<SchedulerTaskForm>) => void;
  availableTools: ToolInfo[];
  toolsLoading: boolean;
  toolsError: string | null;
  customExpanded: boolean;
  onToggleCustomExpanded: () => void;
  onRetry: () => Promise<void>;
}) {
  return (
    <ExecutionToolsSelect
      toolSelection={form.toolSelection}
      availableTools={availableTools}
      toolsLoading={toolsLoading}
      toolsError={toolsError}
      customExpanded={customExpanded}
      onToggleCustomExpanded={onToggleCustomExpanded}
      onRetry={onRetry}
      onChange={(selection) => update({ toolSelection: selection })}
    />
  );
}

export function SchedulerSandboxPolicySelect({
  value,
  update,
}: {
  value: SandboxPolicy;
  update: (partial: Partial<SchedulerTaskForm>) => void;
}) {
  return (
    <ExecutionSandboxPolicySelect
      value={value}
      onChange={(sandboxPolicy) => update({ sandboxPolicy })}
      style={inputStyle}
    />
  );
}
