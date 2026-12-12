"use client";

import { useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { StatusBadge } from "@/components/scheduler/StatusBadge";
import { CronHumanizer } from "@/components/scheduler/CronHumanizer";
import { useNow } from "@/components/scheduler/useNow";
import { formatCompactRelative } from "@/components/scheduler/utils";
import { isOnceTaskDone } from "@/lib/shared/cron-human";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewChip } from "@/components/main-view/MainViewChip";
import { MainViewNameBadge } from "@/components/main-view/MainViewNameBadge";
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
import { taskOrigin } from "@/lib/shared/scheduler-origin";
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
    <MainViewContainer>
      <MainViewHeader
        title={t("Scheduled tasks")}
        count={tasks.length > 0 ? t("{n} tasks", { n: tasks.length }) : null}
        onNew={() => void openSchedulerForm(null, cwd)}
        newLabel={t("New task")}
        chips={FILTERS.map((f) => (
          <MainViewChip
            key={f.id}
            label={t(f.label)}
            active={filter === f.id}
            onClick={() => setSchedulerFilter(f.id)}
          />
        ))}
        search={{
          value: query,
          onChange: setSchedulerQuery,
          placeholder: t("Search name, cron, prompt..."),
        }}
      />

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
            style={{
              display: "inline-block",
              width: 6,
              height: 6,
              borderRadius: "var(--radius-circle)",
              background: "currentColor",
            }}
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
    </MainViewContainer>
  );
}

function TaskRow({ task, now }: { task: ScheduledTask; now: number }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const showErrorBadge = isSchedulerErrorStatus(task.lastRunStatus);

  const nextLabel = !task.enabled
    ? t("Paused")
    : isOnceTaskDone(task)
      ? t("Executed")
      : t("Next: {time}", { time: formatCompactRelative(now, task.nextRunAt, locale) });

  const handleToggle = async (enabled: boolean) => {
    try {
      await toggleSchedulerTask(task.id, enabled);
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error ? e.message : t("Failed to toggle task") });
    }
  };

  const origin = taskOrigin(task.source);

  return (
    <MainViewListRow
      id={task.id}
      name={task.name}
      nameSuffix={
        origin.kind === "agent" ? <MainViewNameBadge>{t("Created in conversation")}</MainViewNameBadge> : null
      }
      leading={
        <>
          <StatusBadge status={isOnceTaskDone(task) ? "done" : task.enabled ? "enabled" : "paused"} size="sm" bare />
          {showErrorBadge && (
            <AlertIcon
              width={11}
              height={11}
              role="img"
              aria-label={t("Failed")}
              style={{
                color:
                  task.lastRunStatus === "timeout" || task.lastRunStatus === "interrupted"
                    ? "var(--warning)"
                    : "var(--error)",
                flexShrink: 0,
              }}
            />
          )}
        </>
      }
      description={
        <>
          <CronHumanizer cron={task.cron} showCode={false} timezone={task.timezone} />
          {` · ${nextLabel}`}
        </>
      }
      trailing={
        <ToggleSwitch on={task.enabled} onChange={(next) => void handleToggle(next)} size="sm" label={t("Enabled")} />
      }
    />
  );
}
