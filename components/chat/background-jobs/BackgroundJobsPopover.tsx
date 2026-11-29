"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  BACKGROUND_JOB_OUTPUT_TAIL_BYTES,
  backgroundJobStateColor,
  backgroundJobStatusLabel,
  resolveBackgroundJobDuration,
  type BackgroundJobView,
} from "@/lib/shared/background-jobs";
import { formatDuration } from "@/components/scheduler/utils";

const JOB_ID_STYLE: React.CSSProperties = {
  flexShrink: 0,
  fontFamily: "var(--font-mono)",
  fontSize: 11,
  fontWeight: 600,
  color: "var(--text-muted)",
};

const META_STYLE: React.CSSProperties = {
  flexShrink: 0,
  fontSize: 11,
  color: "var(--text-dim)",
};

const COMMAND_STYLE: React.CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  lineHeight: 1.5,
  color: "var(--text)",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
};

const OUTPUT_STYLE: React.CSSProperties = {
  margin: 0,
  maxHeight: 128,
  overflowY: "auto",
  padding: "6px 8px",
  borderRadius: "var(--radius-xs)",
  background: "var(--bg)",
  fontFamily: "var(--font-mono)",
  fontSize: 11,
  lineHeight: 1.5,
  color: "var(--text-muted)",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
};

function JobRow({ job }: { job: BackgroundJobView }) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const ticking = job.status === "running";
  const duration = formatDuration(resolveBackgroundJobDuration(job, now));

  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [ticking]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5, padding: "9px 8px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            flexShrink: 0,
            background: backgroundJobStateColor(job.status, job.exitCode),
          }}
        />
        <span style={JOB_ID_STYLE}>{job.jobId}</span>
        <span style={{ ...META_STYLE, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {backgroundJobStatusLabel(job.status, job.exitCode, t)}
          {duration ? ` · ${duration}` : ""}
        </span>
      </div>
      <div style={COMMAND_STYLE}>{job.command}</div>
      <pre style={OUTPUT_STYLE}>{job.output.trimEnd() || t("No output yet")}</pre>
      {job.outputTruncated && (
        <span style={{ ...META_STYLE, fontSize: 10 }}>
          {t("Showing only the last {size}", { size: `${BACKGROUND_JOB_OUTPUT_TAIL_BYTES / 1024}KB` })}
        </span>
      )}
    </div>
  );
}

interface Props {
  jobs: BackgroundJobView[];
  loading: boolean;
  error: boolean;
}

export function BackgroundJobsPopover({ jobs, loading, error }: Props) {
  const { t } = useI18n();

  return (
    <>
      <div style={{ flexShrink: 0, padding: "5px 8px 7px", fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
        {t("Background jobs")}
      </div>
      <div style={{ minHeight: 0, overflowY: "auto", padding: "0 2px 2px" }}>
        {loading ? (
          <div style={{ padding: "12px 8px", color: "var(--text-dim)", fontSize: 11 }}>{t("Loading...")}</div>
        ) : error ? (
          <div style={{ padding: "12px 8px", color: "var(--error)", fontSize: 11 }}>
            {t("Failed to load background jobs")}
          </div>
        ) : jobs.length === 0 ? (
          <div style={{ padding: "12px 8px", color: "var(--text-dim)", fontSize: 11 }}>{t("No background jobs")}</div>
        ) : (
          jobs.map((job, index) => (
            <div key={job.jobId} style={index === 0 ? undefined : { borderTop: "1px solid var(--border)" }}>
              <JobRow job={job} />
            </div>
          ))
        )}
      </div>
    </>
  );
}
