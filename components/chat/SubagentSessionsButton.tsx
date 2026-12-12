"use client";

import { useCallback, useRef, useState } from "react";
import { Bot } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { hasRunningSubagentTask } from "@/lib/shared/subagent-task-duration";
import type { SubagentSessionStatsView, SubagentTaskSummary } from "@/lib/shared/types";
import { PopoverPortal, useDismissableLayer } from "@/components/ui/popover";
import { useOptionalConfirm } from "@/components/ui/ConfirmDialog";
import { SubagentSessionsPopover } from "./subagent-sessions/SubagentSessionsPopover";
import { ChatCornerControl } from "./ChatCornerControl";

interface Props {
  parentSessionId: string | null;
  tasks: SubagentTaskSummary[];
  sessions: SubagentSessionStatsView[];
  loading: boolean;
  error: boolean;
  onReload: () => void;
  onOpenSession: (sessionId: string) => void;
  modelNames?: Record<string, string>;
  modelIcons?: Record<string, string>;
}

export function SubagentSessionsButton({
  parentSessionId,
  tasks,
  sessions,
  loading,
  error,
  onReload,
  onOpenSession,
  modelNames,
  modelIcons,
}: Props) {
  const { t } = useI18n();
  const { show: showToast } = useToast();
  const confirm = useOptionalConfirm();
  const [open, setOpen] = useState(false);
  const [stoppingAll, setStoppingAll] = useState(false);
  const [confirmingStopAll, setConfirmingStopAll] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const handleToggle = useCallback(() => {
    setOpen((value) => !value);
    onReload();
  }, [onReload]);

  const handleDismiss = useCallback(() => {
    setOpen(false);
  }, []);

  useDismissableLayer({
    enabled: open && !confirmingStopAll,
    containerRef: rootRef,
    contentRef: popoverRef,
    triggerRef,
    onDismiss: handleDismiss,
  });

  const handleOpenSession = (sessionId: string) => {
    setOpen(false);
    onOpenSession(sessionId);
  };

  const handleStopAll = useCallback(async () => {
    if (!parentSessionId || stoppingAll || confirmingStopAll) return;
    setConfirmingStopAll(true);
    let confirmed = false;
    try {
      confirmed = await confirm({
        title: t("Stop all subagent tasks"),
        description: t("Stops every unfinished subagent task in this session, including queued tasks."),
        confirmLabel: t("Stop all"),
        destructive: true,
      });
    } finally {
      setConfirmingStopAll(false);
    }
    if (!confirmed) return;

    setStoppingAll(true);
    try {
      const response = await fetch(`/api/sessions/${encodeURIComponent(parentSessionId)}/subagents/stop-all`, {
        method: "POST",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      onReload();
    } catch {
      showToast({ kind: "error", message: t("Failed to stop subagent tasks") });
    } finally {
      setStoppingAll(false);
    }
  }, [confirm, confirmingStopAll, onReload, parentSessionId, showToast, stoppingAll, t]);

  const running = hasRunningSubagentTask(tasks);

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <ChatCornerControl
        ref={triggerRef}
        label={t("SubAgent ({count})", { count: tasks.length })}
        count={tasks.length}
        attention={running}
        expanded={open}
        onClick={handleToggle}
      >
        <Bot size={14} strokeWidth={1.8} aria-hidden="true" />
      </ChatCornerControl>

      <PopoverPortal
        open={open}
        triggerRef={triggerRef}
        popoverRef={popoverRef}
        align="end"
        gap={8}
        contentDeps={[tasks, sessions, loading, error, stoppingAll]}
        ariaLabel={t("Subagent sessions")}
        style={{
          width: 560,
          maxWidth: "calc(100vw - 32px)",
          maxHeight: "min(70vh, 640px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          padding: 6,
          background: "var(--bg-panel)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          boxShadow: "var(--elevation-prominent)",
        }}
      >
        <SubagentSessionsPopover
          tasks={tasks}
          sessions={sessions}
          loading={loading}
          error={error}
          stoppingAll={stoppingAll}
          onStopAll={() => void handleStopAll()}
          onOpenSession={handleOpenSession}
          modelNames={modelNames}
          modelIcons={modelIcons}
        />
      </PopoverPortal>
    </div>
  );
}
