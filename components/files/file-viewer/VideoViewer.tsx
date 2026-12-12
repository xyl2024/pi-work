"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { getFileName } from "@/lib/shared/file-paths";
import { useFileAccess } from "@/components/files/FileAccessProvider";
import { useToast } from "../../ui/Toast";
import { Tooltip } from "../../ui/Tooltip";
import { formatDuration, formatSize } from "./utils";

export function VideoViewer({ filePath }: { filePath: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const [watching, setWatching] = useState(false);
  const [bust, setBust] = useState(0);
  const [size, setSize] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const access = useFileAccess();

  const ext = getFileName(filePath).toLowerCase().split(".").pop() ?? "";

  useEffect(() => {
    setBust(0);
    setSize(null);
    setDuration(null);
    setResolution(null);
    setError(null);
    setWatching(false);

    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }

    const watchUrl = access.watchUrl(filePath);
    if (watchUrl === null) return;
    const es = new EventSource(watchUrl);
    esRef.current = es;

    es.addEventListener("connected", () => setWatching(true));
    es.addEventListener("change", (e) => {
      try {
        const d = JSON.parse((e as MessageEvent).data) as { size?: number };
        if (typeof d.size === "number") setSize(d.size);
      } catch {}
      setDuration(null);
      setResolution(null);
      setError(null);
      setBust((b) => b + 1);
    });
    es.addEventListener("error", () => setWatching(false));
    es.onerror = () => setWatching(false);

    return () => {
      es.close();
      esRef.current = null;
    };
  }, [filePath, access]);

  const src = access.readUrl(filePath, bust || undefined);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "4px 16px",
          borderBottom: "1px solid var(--border)",
          fontSize: 11,
          color: "var(--text-dim)",
          background: "var(--bg)",
          flexShrink: 0,
        }}
      >
        <span>{ext || "video"}</span>
        {resolution && (
          <span>
            {resolution.w}×{resolution.h}
          </span>
        )}
        {duration != null && <span>{formatDuration(duration)}</span>}
        {size != null && <span>{formatSize(size)}</span>}
        <Tooltip content={watching ? t("Live sync active") : t("Not watching")}>
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              color: watching ? "var(--success)" : "var(--text-dim)",
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "var(--radius-circle)",
                background: watching ? "var(--success)" : "var(--border)",
                display: "inline-block",
                boxShadow: watching ? "0 0 4px var(--success)" : "none",
              }}
            />
            {watching ? t("live") : t("static")}
          </span>
        </Tooltip>
      </div>
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "var(--bg-panel)",
          minHeight: 0,
        }}
      >
        <div style={{ width: "min(900px, 100%)", maxHeight: "100%" }}>
          {error && (
            <div style={{ color: "var(--error)", fontSize: 13, marginBottom: 12, textAlign: "center" }}>{error}</div>
          )}
          <video
            key={src}
            controls
            preload="metadata"
            src={src}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(Number.isFinite(v.duration) ? v.duration : null);
              setResolution({ w: v.videoWidth, h: v.videoHeight });
            }}
            onError={() => {
              if (!error) toast.show({ kind: "error", message: t("Failed to load file") });
              setError(t("Failed to load video"));
            }}
            style={{ width: "100%", maxHeight: "100%", display: "block" }}
          />
        </div>
      </div>
    </div>
  );
}
