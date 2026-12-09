"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useSandboxCapability } from "@/hooks/useSandboxCapability";
import { AnimatedPopover } from "@/components/ui/AnimatedPopover";
import { Tooltip } from "@/components/ui/Tooltip";
import { CheckIcon, ICONS } from "@/components/ui/icons";
import { chatInputMetrics, TOOLBAR_ICON_STROKE } from "@/components/chat/chat-input/metrics";
import {
  SANDBOX_MODES,
  SANDBOX_MODE_LABEL,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";
import { sandboxModeChoice } from "@/lib/shared/sandbox-capability";
import styles from "./SandboxPolicySelect.module.css";

export interface SandboxPolicySelectProps {
  value: SandboxPolicy;
  onChange: (policy: SandboxPolicy) => void;
  modeOnly?: boolean;
  variant?: "toolbar" | "field";
  readOnly?: boolean;
}

export function SandboxPolicySelect({
  value,
  onChange,
  modeOnly = false,
  variant = "toolbar",
  readOnly = false,
}: SandboxPolicySelectProps) {
  const { t } = useI18n();
  const capability = useSandboxCapability();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || readOnly) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, readOnly]);

  const label = t(SANDBOX_MODE_LABEL[value.mode]);
  const currentNote = sandboxModeChoice(capability, value.mode).note;
  const triggerClass = [
    variant === "field" ? styles.fieldTrigger : styles.trigger,
    open ? styles.open : "",
    value.mode === "full-access" ? styles.danger : "",
    readOnly ? styles.readOnly : "",
  ].filter(Boolean).join(" ");

  const trigger = variant === "field" ? (
    <button
      type="button"
      aria-label={`${t("Sandbox mode")}: ${label}`}
      aria-haspopup="menu"
      aria-expanded={open}
      className={triggerClass}
      aria-disabled={readOnly || undefined}
      onClick={() => {
        if (readOnly) return;
        setOpen((o) => !o);
      }}
    >
      <ICONS.shield size={chatInputMetrics.toolbarIcon} strokeWidth={TOOLBAR_ICON_STROKE} />
      <span className={styles.fieldLabel}>{label}</span>
    </button>
  ) : (
    <Tooltip content={currentNote === null ? `${t("Sandbox mode")} · ${label}` : `${label} · ${t(currentNote)}`}>
      <button
        type="button"
        aria-label={`${t("Sandbox mode")}: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={triggerClass}
        style={{ width: chatInputMetrics.toolbarButton, height: chatInputMetrics.toolbarButton }}
        aria-disabled={readOnly || undefined}
        onClick={() => {
          if (readOnly) return;
          setOpen((o) => !o);
        }}
      >
        <ICONS.shield size={chatInputMetrics.toolbarIcon} strokeWidth={TOOLBAR_ICON_STROKE} />
      </button>
    </Tooltip>
  );

  return (
    <div className={variant === "field" ? styles.fieldWrap : styles.root}>
      <div ref={rootRef} className={styles.root}>
        {trigger}
        <AnimatedPopover
          open={open && !readOnly}
          role="menu"
          className={[styles.panel, variant === "field" ? styles.panelField : styles.panelToolbar].join(" ")}
        >
          <div className={styles.menu}>
            {SANDBOX_MODES.map((mode) => {
              const choice = sandboxModeChoice(capability, mode);
              const selected = mode === value.mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  disabled={!choice.available}
                  className={[
                    styles.option,
                    selected ? styles.optionSelected : "",
                    choice.available ? "" : styles.optionUnavailable,
                    mode === "full-access" ? styles.optionDanger : "",
                  ].filter(Boolean).join(" ")}
                  onClick={() => {
                    if (!choice.available) return;
                    onChange({ ...value, mode });
                    setOpen(false);
                  }}
                >
                  <span className={styles.optionRow}>
                    <span className={styles.optionLabel}>{t(SANDBOX_MODE_LABEL[mode])}</span>
                    {selected
                      ? <CheckIcon size={10} className={styles.check} />
                      : <span className={styles.checkGap} />}
                  </span>
                  {choice.note !== null && <span className={styles.note}>{t(choice.note)}</span>}
                </button>
              );
            })}
            {!modeOnly && <div className={styles.separator} />}
            {!modeOnly && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={value.approval === "ask"}
                className={styles.approval}
                onClick={() => onChange({ ...value, approval: value.approval === "ask" ? "never" : "ask" })}
              >
                {value.approval === "ask"
                  ? <CheckIcon size={10} className={styles.check} />
                  : <span className={styles.checkGap} />}
                <span>{t("Ask before approving")}</span>
              </button>
            )}
          </div>
        </AnimatedPopover>
      </div>
      {variant === "field" && currentNote !== null && (
        <div className={styles.fieldNote}>{t(currentNote)}</div>
      )}
    </div>
  );
}
