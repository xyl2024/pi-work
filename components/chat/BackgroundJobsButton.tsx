"use client";

import { useCallback, useRef, useState } from "react";
import { SquareTerminal } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";
import { hasRunningBackgroundJob } from "@/lib/shared/background-jobs";
import { useCwdStatus } from "@/lib/client/status-stream-hooks";
import { PopoverPortal, useDismissableLayer } from "@/components/ui/popover";
import { BackgroundJobsPopover } from "./background-jobs/BackgroundJobsPopover";
import { ChatCornerControl } from "./ChatCornerControl";

interface Props {
  sessionId: string | null;
  cwd: string | null;
}

export function BackgroundJobsButton({ sessionId, cwd }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const status = useCwdStatus(cwd);
  const jobs = (sessionId === null ? undefined : status?.jobs[sessionId]) ?? [];
  const loading = status === undefined && cwd !== null;

  const handleDismiss = useCallback(() => setOpen(false), []);

  useDismissableLayer({
    enabled: open,
    containerRef: rootRef,
    contentRef: popoverRef,
    triggerRef,
    onDismiss: handleDismiss,
  });

  const disabled = !sessionId;
  const running = hasRunningBackgroundJob(jobs) && !disabled;

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <ChatCornerControl
        ref={triggerRef}
        label={t("Background jobs ({count})", { count: jobs.length })}
        count={jobs.length}
        attention={running}
        expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <SquareTerminal size={14} strokeWidth={1.8} aria-hidden="true" />
      </ChatCornerControl>

      <PopoverPortal
        open={open && !disabled}
        triggerRef={triggerRef}
        popoverRef={popoverRef}
        align="end"
        gap={8}
        contentDeps={[jobs, loading]}
        ariaLabel={t("Background jobs")}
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
        <BackgroundJobsPopover jobs={jobs} loading={loading} />
      </PopoverPortal>
    </div>
  );
}
