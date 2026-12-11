"use client";

import { Tooltip } from "@/components/ui/Tooltip";
import { ICONS } from "@/components/ui/icons";
import { useI18n } from "@/hooks/useI18n";
import { useVoiceInputEntry } from "@/hooks/voiceInputStore";
import { VoiceInputButton } from "@/components/chat/chat-input/VoiceInputButton";
import type { PanelMode } from "@/lib/shared/panelTabs";

export interface NarrowBottomBarProps {
  panelOpenCount: number;
  panelMode: PanelMode;
  onTogglePanel: () => void;
  terminalOpen: boolean;
  onToggleTerminal: () => void;
}

const BAR_HEIGHT = 44;
const BUTTON_SIZE = 40;

export function NarrowBottomBar({
  panelOpenCount,
  panelMode,
  onTogglePanel,
  terminalOpen,
  onToggleTerminal,
}: NarrowBottomBarProps) {
  const { t } = useI18n();
  const voiceInput = useVoiceInputEntry();
  const panelOpen = panelMode !== "closed";

  const buttonStyle = (active: boolean): React.CSSProperties => ({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    padding: 0,
    border: "none",
    background: active ? "var(--bg-hover)" : "transparent",
    color: active ? "var(--accent)" : undefined,
    cursor: "pointer",
    flexShrink: 0,
  });

  return (
    <div
      data-hit-surface
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "var(--space-2)",
        minHeight: BAR_HEIGHT,
        boxSizing: "border-box",
        flexShrink: 0,
        paddingLeft: "calc(var(--space-4) + var(--safe-inline))",
        paddingRight: "calc(var(--space-4) + var(--safe-inline))",
        paddingBottom: "var(--safe-bottom)",
        background: "var(--bg-app)",
      }}
    >
      <Tooltip content={panelOpen ? t("Hide panel") : t("Show panel")}>
        <button
          type="button"
          data-hit
          data-narrow-bottom-bar="panel"
          aria-label={panelOpen ? t("Hide panel") : t("Show panel")}
          aria-pressed={panelOpen}
          disabled={panelOpenCount === 0}
          onClick={onTogglePanel}
          className="rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          style={{ ...buttonStyle(panelOpen), opacity: panelOpenCount === 0 ? 0.4 : 1 }}
        >
          <ICONS.panelRight size={18} />
        </button>
      </Tooltip>
      <Tooltip content={t("Terminal")}>
        <button
          type="button"
          data-hit
          data-narrow-bottom-bar="terminal"
          aria-label={t("Terminal")}
          aria-pressed={terminalOpen}
          onClick={onToggleTerminal}
          className="rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          style={buttonStyle(terminalOpen)}
        >
          <ICONS.terminal size={18} />
        </button>
      </Tooltip>
      {voiceInput && (
        <span data-narrow-bottom-bar="voice" style={{ display: "inline-flex", flexShrink: 0 }}>
          <VoiceInputButton
            phase={voiceInput.phase}
            elapsedMs={voiceInput.elapsedMs}
            level={voiceInput.level}
            disabled={voiceInput.disabled}
            size={BUTTON_SIZE}
            onClick={voiceInput.onToggle}
          />
        </span>
      )}
    </div>
  );
}
