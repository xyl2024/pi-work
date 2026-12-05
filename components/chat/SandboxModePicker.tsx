"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useSandboxCapability } from "@/hooks/useSandboxCapability";
import { Tooltip } from "../ui/Tooltip";
import { AnimatedPopover } from "../ui/AnimatedPopover";
import { ICONS } from "../ui/icons";
import { chatInputMetrics, TOOLBAR_ICON_STROKE } from "./chat-input/metrics";
import { FULL_ACCESS_RED } from "../ui/permission-mode-colors";
import {
  SANDBOX_MODES,
  SANDBOX_MODE_LABEL,
  type SandboxMode,
} from "@/lib/shared/sandbox-policy";
import { sandboxModeChoice } from "@/lib/shared/sandbox-capability";

interface Props {
  value: SandboxMode;
  onChange: (mode: SandboxMode) => void;
}

function modeColor(mode: SandboxMode): string {
  return mode === "full-access" ? FULL_ACCESS_RED : "var(--text-muted)";
}

export function SandboxModePicker({ value, onChange }: Props) {
  const { t } = useI18n();
  const capability = useSandboxCapability();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const label = t(SANDBOX_MODE_LABEL[value]);
  const currentNote = sandboxModeChoice(capability, value).note;

  return (
    <div ref={rootRef} style={{ position: "relative", display: "flex", alignItems: "center" }}>
      <Tooltip content={currentNote === null ? `${t("Sandbox mode")} · ${label}` : `${label} · ${t(currentNote)}`}>
        <button
          type="button"
          aria-label={`${t("Sandbox mode")}: ${label}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: chatInputMetrics.toolbarButton,
            height: chatInputMetrics.toolbarButton,
            padding: 0,
            flexShrink: 0,
            border: "none",
            borderRadius: "50%",
            background: value === "full-access"
              ? `color-mix(in srgb, ${FULL_ACCESS_RED} 16%, transparent)`
              : open ? "var(--bg-hover)" : "none",
            color: modeColor(value),
            cursor: "pointer",
            transition: "background var(--dur-base), color var(--dur-base)",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = value === "full-access"
              ? `color-mix(in srgb, ${FULL_ACCESS_RED} 24%, transparent)`
              : "var(--bg-hover)";
            e.currentTarget.style.color = value === "full-access" ? FULL_ACCESS_RED : "var(--text)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = value === "full-access"
              ? `color-mix(in srgb, ${FULL_ACCESS_RED} 16%, transparent)`
              : open ? "var(--bg-hover)" : "none";
            e.currentTarget.style.color = modeColor(value);
          }}
        >
          <ICONS.shield size={chatInputMetrics.toolbarIcon} strokeWidth={TOOLBAR_ICON_STROKE} />
        </button>
      </Tooltip>

      <AnimatedPopover
        open={open}
        role="menu"
        style={{
          position: "absolute",
          bottom: "calc(100% + 6px)",
          right: 0,
          zIndex: 120,
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          boxShadow: "var(--elevation-prominent)",
          minWidth: 180,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", padding: 6 }}>
          {SANDBOX_MODES.map((mode) => {
            const choice = sandboxModeChoice(capability, mode);
            const selected = mode === value;
            return (
              <button
                key={mode}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-disabled={!choice.available}
                disabled={!choice.available}
                onClick={() => {
                  if (!choice.available) return;
                  onChange(mode);
                  setOpen(false);
                }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  width: "100%",
                  alignItems: "stretch",
                  gap: 2,
                  padding: "8px 10px",
                  border: "none",
                  borderRadius: "var(--radius-sm)",
                  background: selected ? "var(--bg-selected)" : "transparent",
                  color: mode === "full-access" ? FULL_ACCESS_RED : "var(--text)",
                  cursor: choice.available ? "pointer" : "not-allowed",
                  opacity: choice.available ? 1 : 0.55,
                  textAlign: "left",
                  fontSize: 12.5,
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ flex: 1 }}>{t(SANDBOX_MODE_LABEL[mode])}</span>
                  {selected && <span style={{ color: "var(--accent)" }}>✓</span>}
                </span>
                {choice.note !== null && (
                  <span style={{ fontSize: 11, lineHeight: 1.35, color: "var(--text-dim)" }}>
                    {t(choice.note)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </AnimatedPopover>
    </div>
  );
}
