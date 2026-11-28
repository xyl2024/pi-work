"use client";

import { useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { StatusBadge } from "@/components/scheduler/StatusBadge";
import { CronHumanizer } from "@/components/scheduler/CronHumanizer";
import { useNow } from "@/components/scheduler/useNow";
import { formatCompactRelative, isOnceDone } from "@/components/scheduler/utils";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import {
  openSchedulerForm,
  openSchedulerTask,
  reloadSchedulerTasks,
  setSchedulerFilter,
  setSchedulerQuery,
  toggleSchedulerTask,
  useSchedulerPanel,
} from "@/lib/client/scheduler-panel";
import {
  filterSchedulerTasks,
  isSchedulerErrorStatus,
  schedulerListState,
  type SchedulerFilter,
} from "@/lib/shared/scheduler-filter";
import type { ScheduledTask } from "@/lib/shared/scheduler";
import { AlertIcon } from "@/components/ui/icons";

const FILTERS: { id: SchedulerFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "enabled", label: "Enabled" },
  { id: "disabled", label: "Paused" },
  { id: "error", label: "Has errors" },
];

export function SchedulerTaskList({ cwd }: { cwd: string | null }) {
  const { t } = useI18n();
  const { view } = useSchedulerPanel();
  const { tasks, loaded, loadError, filter, query, selectedTaskId } = view;
  const now = useNow(30_000);

  const filtered = useMemo(() => filterSchedulerTasks(tasks, filter, query), [tasks, filter, query]);
  const runningCount = tasks.filter((task) => task.lastRunStatus === "running").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <MainViewHeader
        title={t("Scheduled tasks")}
        count={tasks.length > 0 ? t("{n} tasks", { n: tasks.length }) : null}
        onNew={() => void openSchedulerForm(null, cwd)}
        newLabel={t("New task")}
        search={{
          value: query,
          onChange: setSchedulerQuery,
          placeholder: t("Search name, cron, prompt..."),
        }}
      />

      <div style={{ padding: "0 16px 12px", display: "flex", gap: 4, flexWrap: "wrap", flexShrink: 0 }}>
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSchedulerFilter(f.id)}
              style={{
                padding: "3px 10px",
                fontSize: 12,
                border: "1px solid",
                borderColor: active ? "var(--accent)" : "var(--border)",
                background: active ? "var(--bg-selected)" : "transparent",
                color: active ? "var(--accent)" : "var(--text-muted)",
                borderRadius: "var(--radius-pill)",
                cursor: "pointer",
                fontFamily: "inherit",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              {t(f.label)}
            </button>
          );
        })}
      </div>

      {runningCount > 0 && (
        <div
          style={{
            margin: "0 16px 8px",
            padding: "6px 10px",
            background: "var(--info-bg)",
            color: "var(--info)",
            fontSize: 12,
            borderRadius: "var(--radius-sm)",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          <span
            data-running-pulse="true"
            style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "currentColor" }}
          />
          {t("{n} tasks running", { n: runningCount })}
        </div>
      )}

      <MainViewList
        ids={filtered.map((task) => task.id)}
        selectedId={selectedTaskId}
        onSelect={(id) => void openSchedulerTask(id)}
        listState={schedulerListState({
          loaded,
          loadError,
          taskCount: tasks.length,
          visibleCount: filtered.length,
          query,
        })}
        onRetry={reloadSchedulerTasks}
        onClearSearch={() => setSchedulerQuery("")}
        empty={t("No scheduled tasks yet")}
        ariaLabel={t("Scheduled tasks")}
        rows={filtered.map((task) => (
          <TaskRow key={task.id} task={task} now={now} />
        ))}
      />
    </div>
  );
}

function TaskRow({ task, now }: { task: ScheduledTask; now: number }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const showErrorBadge = isSchedulerErrorStatus(task.lastRunStatus);

  const nextLabel = !task.enabled
    ? t("Paused")
    : isOnceDone(task)
      ? t("Executed")
      : t("Next: {time}", { time: formatCompactRelative(now, task.nextRunAt, locale) });

  const handleToggle = async (enabled: boolean) => {
    try {
      await toggleSchedulerTask(task.id, enabled);
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error ? e.message : t("Failed to toggle task") });
    }
  };

  return (
    <MainViewListRow
      id={task.id}
      name={task.name}
      leading={
        <StatusBadge status={isOnceDone(task) ? "done" : task.enabled ? "enabled" : "paused"} size="sm" bare />
      }
      description={
        <>
          <CronHumanizer cron={task.cron} showCode={false} timezone={task.timezone} />
          {` · ${nextLabel}`}
        </>
      }
      trailing={
        <>
          {showErrorBadge && (
            <AlertIcon
              width={11}
              height={11}
              style={{
                color:
                  task.lastRunStatus === "timeout" || task.lastRunStatus === "interrupted"
                    ? "var(--warning)"
                    : "var(--error)",
                flexShrink: 0,
              }}
            />
          )}
          <ToggleSwitch
            on={task.enabled}
            onChange={(next) => void handleToggle(next)}
            size="sm"
            label={t("Enabled")}
          />
        </>
      }
    />
  );
}
