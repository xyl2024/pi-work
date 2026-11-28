"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { Tooltip } from "@/components/ui/Tooltip";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { CollapsiblePanel } from "@/components/ui/CollapsiblePanel";
import { StatusBadge } from "@/components/scheduler/StatusBadge";
import { CronHumanizer } from "@/components/scheduler/CronHumanizer";
import { TaskRunsTab, type RunFilter } from "@/components/scheduler/TaskRunsTab";
import { TaskPromptTab } from "@/components/scheduler/TaskPromptTab";
import { formatRelative } from "@/components/scheduler/utils";
import { isOnceTaskDone } from "@/lib/shared/cron-human";
import { useNow } from "@/components/scheduler/useNow";
import { fetchTaskRuns, fetchWechatChannels } from "@/lib/client/scheduler-io";
import { schedulerPollDelayMs } from "@/lib/shared/scheduler-cadence";
import { resolveSchedulerRunSelection } from "@/lib/shared/scheduler-runs";
import {
  openSchedulerForm,
  removeSchedulerTask,
  schedulerPanel,
  setSchedulerRunSelected,
  setSchedulerRunsVisible,
  toggleSchedulerTask,
  triggerSchedulerTaskNow,
  useSchedulerPanel,
} from "@/lib/client/scheduler-panel";
import {
  SCHEDULER_DETAIL_SECTION_DEFAULT_OPEN,
  SCHEDULER_RUNS_MIN_HEIGHT,
  type SchedulerDetailSection,
} from "@/lib/shared/scheduler-detail";
import type { TaskRun } from "@/lib/shared/scheduler";
import { sessionShortId, taskOrigin } from "@/lib/shared/scheduler-origin";
import { ChevronDownIcon, EditIcon, ExternalLinkIcon, PlayIcon, TrashIcon } from "@/components/ui/icons";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { SchedulerExecutionConfig } from "./SchedulerExecutionConfig";

interface ChannelMeta {
  [channelId: string]: { name: string; status: string };
}

export function SchedulerDetailPage({
  taskId,
  onOpenSession,
  onBack,
}: {
  taskId: string;
  onOpenSession: (sessionId: string) => void;
  onBack?: () => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const { view } = useSchedulerPanel();
  const { tasks, meta, triggering, selectedRunId } = view;
  const task = tasks.find((item) => item.id === taskId) ?? null;
  const now = useNow(30_000);

  const [openSections, setOpenSections] = useState<Record<SchedulerDetailSection, boolean>>(
    SCHEDULER_DETAIL_SECTION_DEFAULT_OPEN,
  );
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runFilter, setRunFilter] = useState<RunFilter>("all");
  const [channelMeta, setChannelMeta] = useState<ChannelMeta | null>(null);

  const loadRuns = useCallback(async () => {
    setRunsLoading(true);
    try {
      const next = await fetchTaskRuns(taskId);
      if (schedulerPanel.get().selectedTaskId !== taskId) return;
      setRuns(next);
      const resolved = resolveSchedulerRunSelection(next, schedulerPanel.get().selectedRunId);
      if (resolved !== schedulerPanel.get().selectedRunId) setSchedulerRunSelected(resolved);
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error ? e.message : t("Failed to load runs") });
    } finally {
      setRunsLoading(false);
    }
  }, [taskId, toast, t]);

  useEffect(() => {
    setRuns([]);
    setRunFilter("all");
    void loadRuns();
  }, [taskId, loadRuns]);

  useEffect(() => {
    setSchedulerRunsVisible(true);
    return () => setSchedulerRunsVisible(false);
  }, []);

  useEffect(() => {
    const delay = schedulerPollDelayMs({
      runsVisible: runs.some((run) => run.status === "running"),
      hidden: typeof document !== "undefined" && document.hidden,
    });
    if (delay === null) return;
    const timer = setTimeout(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadRuns();
    }, delay);
    return () => clearTimeout(timer);
  }, [runs, loadRuns]);

  useEffect(() => {
    const onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) void loadRuns();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [loadRuns]);

  useEffect(() => {
    let alive = true;
    void fetchWechatChannels().then((channels) => {
      if (!alive) return;
      const meta: ChannelMeta = {};
      for (const channel of channels) meta[channel.id] = { name: channel.name, status: channel.status };
      setChannelMeta(meta);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (task === null) {
    return (
      <div
        style={{
          display: "flex",
          height: "100%",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-muted)",
          fontSize: 13,
        }}
      >
        {t("Task not found")}
      </div>
    );
  }

  const handleToggle = async (nextEnabled: boolean) => {
    try {
      await toggleSchedulerTask(task.id, nextEnabled);
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error ? e.message : t("Failed to toggle task") });
    }
  };

  const handleTrigger = async () => {
    try {
      const triggered = await triggerSchedulerTaskNow(task.id);
      if (!triggered) return;
      toast.show({ kind: "success", message: t("Task triggered") });
      void loadRuns();
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error ? e.message : t("Failed to trigger task") });
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: t("Delete task"),
      description: t("Delete this task and all its run history? This cannot be undone."),
      confirmLabel: t("Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeSchedulerTask(task.id);
      toast.show({ kind: "success", message: t("Task deleted") });
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error ? e.message : t("Delete failed") });
    }
  };

  const toggleSection = (section: SchedulerDetailSection) => {
    setOpenSections((current) => ({ ...current, [section]: !current[section] }));
  };

  const origin = taskOrigin(task.source);

  return (
    <MainViewContainer>
      <MainViewDetailHeader
        title={task.name}
        onBack={onBack ?? null}
        badge={<StatusBadge status={isOnceTaskDone(task) ? "done" : task.enabled ? "enabled" : "paused"} size="md" />}
        actions={
          <>
            <ToggleSwitch
              on={task.enabled}
              onChange={(next) => void handleToggle(next)}
              size="sm"
              label={t("Enabled")}
            />
            <button type="button" onClick={() => void openSchedulerForm(task, null)} style={actionButtonStyle}>
              <EditIcon width={11} height={11} />
              {t("Edit")}
            </button>
            <button
              type="button"
              onClick={() => void handleTrigger()}
              disabled={triggering}
              style={{ ...actionButtonStyle, cursor: triggering ? "default" : "pointer", opacity: triggering ? 0.6 : 1 }}
            >
              <PlayIcon width={11} height={11} />
              {triggering ? t("Triggering...") : t("Run now")}
            </button>
            <Tooltip content={t("Delete task")}>
              <button
                type="button"
                onClick={() => void handleDelete()}
                aria-label={t("Delete task")}
                style={{ ...iconButtonStyle, color: "var(--error)" }}
              >
                <TrashIcon width={12} height={12} />
              </button>
            </Tooltip>
          </>
        }
        meta={
          <>
            <CronHumanizer cron={task.cron} previewCount={5} showCode timezone={task.timezone} />
            <SummaryMeta label={t("Next run")}>
              {task.enabled
                ? task.nextRunAt
                  ? formatRelative(now, task.nextRunAt, locale)
                  : "—"
                : t("Paused, will not trigger")}
            </SummaryMeta>
            <SummaryMeta label={t("Last run")}>
              {task.lastRunAt ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {formatRelative(now, task.lastRunAt, locale)}
                  {task.lastRunStatus && <StatusBadge status={task.lastRunStatus} size="sm" />}
                </span>
              ) : (
                t("Never run")
              )}
            </SummaryMeta>
            {origin.kind === "agent" && (
              <SummaryMeta label={t("Created in conversation")}>
                {origin.sessionId === null ? (
                  "—"
                ) : (
                  <Tooltip content={t("Open session")}>
                    <button
                      type="button"
                      onClick={() => onOpenSession(origin.sessionId!)}
                      aria-label={t("Open session")}
                      style={sessionLinkStyle}
                    >
                      <span style={{ fontFamily: "var(--font-mono)" }}>{sessionShortId(origin.sessionId)}</span>
                      <ExternalLinkIcon width={10} height={10} />
                    </button>
                  </Tooltip>
                )}
              </SummaryMeta>
            )}
          </>
        }
      />

      <div style={detailBodyStyle}>
        <div style={disclosureRegionStyle}>
          <Disclosure
            label={t("Prompt")}
            open={openSections.prompt}
            onToggle={() => toggleSection("prompt")}
          >
            <TaskPromptTab task={task} />
          </Disclosure>
          <Disclosure
            label={t("Execution config")}
            open={openSections.config}
            onToggle={() => toggleSection("config")}
          >
            <SchedulerExecutionConfig
              task={task}
              channelMeta={channelMeta}
              modelIcons={meta?.modelIcons}
            />
          </Disclosure>
        </div>

        <div style={runsSectionStyle}>
          <div style={runsFillStyle}>
            <TaskRunsTab
              runs={runs}
              loading={runsLoading}
              filter={runFilter}
              onFilterChange={setRunFilter}
              selectedRunId={selectedRunId}
              onSelectRun={setSchedulerRunSelected}
              onOpenSession={onOpenSession}
            />
          </div>
        </div>
      </div>
    </MainViewContainer>
  );
}

function SummaryMeta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6, fontSize: 13, color: "var(--text)" }}>
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{label}</span>
      <span>{children}</span>
    </span>
  );
}

function Disclosure({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <button type="button" onClick={onToggle} aria-expanded={open} style={disclosureButtonStyle}>
        <ChevronDownIcon
          width={12}
          height={12}
          aria-hidden="true"
          style={{ transform: open ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform var(--dur-base) var(--ease-standard)" }}
        />
        {label}
      </button>
      <CollapsiblePanel open={open}>
        <div style={{ padding: "0 20px 16px" }}>{children}</div>
      </CollapsiblePanel>
    </div>
  );
}

const detailBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
};

const disclosureRegionStyle: CSSProperties = {
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  padding: "8px 0",
};

const runsSectionStyle: CSSProperties = {
  flex: "1 0 auto",
  minHeight: SCHEDULER_RUNS_MIN_HEIGHT,
  display: "flex",
  flexDirection: "column",
  padding: "16px 20px",
  boxSizing: "border-box",
};

const runsFillStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
};

const disclosureButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "8px 20px",
  background: "transparent",
  border: "none",
  color: "var(--text-muted)",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
  textAlign: "left",
};

const actionButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  padding: "5px 10px",
  fontSize: 12,
  background: "var(--bg)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
  color: "var(--text-muted)",
  cursor: "pointer",
  fontFamily: "inherit",
} as const;

const sessionLinkStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: 0,
  background: "transparent",
  border: "none",
  borderRadius: "var(--radius-xs)",
  color: "var(--text-muted)",
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
} as const;

const iconButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 28,
  height: 28,
  padding: 0,
  background: "var(--bg)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
  cursor: "pointer",
  fontFamily: "inherit",
} as const;
