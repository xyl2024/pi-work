"use client";

import { useCallback, useRef, useState } from "react";
import { SquareTerminal } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";
import { hasRunningBackgroundJob } from "@/lib/shared/background-jobs";
import { useCwdStatus } from "@/lib/client/status-stream-hooks";
import { PopoverPortal, useDismissableLayer } from "@/components/ui/popover";
import { BackgroundJobsPopover } from "./background-jobs/BackgroundJobsPopover";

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
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        aria-label={t("Background jobs")}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-attention-pulse={running ? "" : undefined}
        className="flex h-9 w-9 items-center justify-center rounded-full border shadow-lg transition-all duration-200 hover:scale-110 disabled:cursor-not-allowed disabled:hover:scale-100"
        style={{
          background: "var(--bg-panel)",
          borderColor: running
            ? "color-mix(in srgb, var(--accent) 55%, var(--border))"
            : "var(--border)",
          color: disabled ? "var(--text-dim)" : "var(--text-muted)",
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <SquareTerminal size={16} strokeWidth={1.8} aria-hidden="true" />
        {jobs.length > 0 && (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              transform: "translate(14px, -14px)",
              minWidth: 18,
              height: 18,
              padding: "0 5px",
              borderRadius: "var(--radius-md)",
              background: "var(--accent)",
              color: "var(--bg)",
              fontSize: 10,
              fontWeight: 700,
              fontFamily: "var(--font-mono)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 0 0 2px var(--bg-panel)",
            }}
          >
            {jobs.length > 99 ? "99+" : jobs.length}
          </span>
        )}
      </button>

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
