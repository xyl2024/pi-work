"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";
import { shortenPath } from "@/lib/client/paths";
import styles from "./ChannelWorkspacePicker.module.css";

export function ChannelWorkspacePicker({
  value,
  options,
  broken = false,
  onPick,
}: {
  value: string | null;
  options: readonly string[];
  broken?: boolean;
  onPick: (cwd: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const label = value ?? t("channels.notSet");

  return (
    <div ref={rootRef} className={styles.root} data-scroll-inset>
      <button
        type="button"
        className={[styles.trigger, open ? styles.triggerOpen : "", broken ? styles.triggerBroken : ""]
          .filter(Boolean)
          .join(" ")}
        aria-label={`${t("channels.configWorkspace")}: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={styles.label}>
          {value ? shortenPath(value) : t("channels.notSet")}
          {broken ? ` (${t("channels.workspaceUnavailable")})` : ""}
        </span>
      </button>
      {open && (
        <div className={styles.panel} data-scroll-inset role="menu">
          {options.length === 0 ? (
            <div className={styles.empty}>{t("channels.noWorkspaces")}</div>
          ) : (
            options.map((cwd) => (
              <Tooltip key={cwd} content={cwd}>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={cwd === value}
                  className={[styles.option, cwd === value ? styles.optionSelected : ""].filter(Boolean).join(" ")}
                  onClick={() => {
                    setOpen(false);
                    if (cwd !== value) onPick(cwd);
                  }}
                >
                  {shortenPath(cwd)}
                </button>
              </Tooltip>
            ))
          )}
        </div>
      )}
    </div>
  );
}
