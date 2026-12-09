"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { Tooltip } from "@/components/ui/Tooltip";
import { SecondaryButton, SegmentedControl, TextInput } from "@/components/settings/controls";
import { setCwdIcon, useCwdIcon } from "@/hooks/cwdIconStore";
import { useInstantSaveValue } from "@/hooks/useInstantSave";
import { createInstantSave } from "@/lib/client/instant-save";
import { useCwdSettingsPanelTarget } from "@/lib/client/cwd-settings-panel-opener";
import { CWD_ICON_NAMES } from "@/lib/shared/lucide-names";
import { encodeEmojiValue, emojiOf } from "@/lib/shared/cwd-icon";
import { CWD_EMOJI_OPTIONS } from "@/components/files/cwd-emoji-list";
import { CWD_ICON_MAP } from "@/components/files/cwd-icon-map";
import { CwdIcon } from "@/components/files/FileIcons";
import { filterCwdEmoji, filterCwdIconNames } from "./icon-search";
import styles from "./IconSection.module.css";

type Tab = "icons" | "emoji";

export function IconSection() {
  const { t } = useI18n();
  const toast = useToast();
  const cwd = useCwdSettingsPanelTarget()?.cwd ?? "";
  const stored = useCwdIcon(cwd) ?? null;

  const [tab, setTab] = useState<Tab>(() => (stored && emojiOf(stored) ? "emoji" : "icons"));
  const [query, setQuery] = useState("");

  const initial = useRef(stored);
  const translate = useRef(t);
  translate.current = t;
  const notify = useRef(toast);
  notify.current = toast;

  const saver = useMemo(
    () =>
      createInstantSave<string | null>({
        initial: initial.current,
        debounceMs: 0,
        write: async (value) => {
          const ok = await setCwdIcon(cwd, value);
          if (!ok) throw new Error(translate.current("Failed to save the icon"));
        },
        report: (error) => {
          notify.current.show({
            kind: "error",
            message:
              error instanceof Error && error.message
                ? error.message
                : translate.current("Failed to save the icon"),
          });
        },
      }),
    [cwd],
  );

  const snapshot = useInstantSaveValue(saver);

  useEffect(() => () => saver.dispose(), [saver]);

  useEffect(() => {
    if (cwd.length === 0) return;
    if (snapshot.status !== "idle") return;
    if (snapshot.value !== snapshot.confirmed) return;
    if (snapshot.value === stored) return;
    saver.reset(stored);
  }, [saver, snapshot, stored, cwd]);

  if (cwd.length === 0) return null;

  const current = snapshot.value;
  const currentEmoji = current ? emojiOf(current) : null;
  const CurrentGlyph = current && !currentEmoji ? CWD_ICON_MAP[current] : undefined;

  const iconNames = tab === "icons" ? filterCwdIconNames(CWD_ICON_NAMES, query) : [];
  const emojiOptions = tab === "emoji" ? filterCwdEmoji(CWD_EMOJI_OPTIONS, query) : [];
  const empty = tab === "icons" ? iconNames.length === 0 : emojiOptions.length === 0;

  return (
    <div className={styles.section}>
      <div className={styles.currentRow}>
        <span className={styles.currentValue} data-cwd-icon={current ?? "default"}>
          {currentEmoji ? (
            <span className={styles.currentGlyph}>{currentEmoji}</span>
          ) : (
            <>
              <span className={styles.currentGlyph}>
                {CurrentGlyph ? <CurrentGlyph size={16} strokeWidth={1.8} /> : <CwdIcon size={16} />}
              </span>
              <span className={styles.currentName}>{current ?? t("Default folder icon")}</span>
            </>
          )}
        </span>
        <SecondaryButton
          onClick={() => saver.set(null)}
          disabled={current === null}
        >
          {t("Restore default icon")}
        </SecondaryButton>
      </div>

      <div className={styles.toolbar}>
        <SegmentedControl
          ariaLabel={t("Custom icon")}
          value={tab}
          onChange={(value) => {
            setTab(value === "emoji" ? "emoji" : "icons");
            setQuery("");
          }}
          options={[
            { value: "icons", label: t("Icons") },
            { value: "emoji", label: t("Emoji") },
          ]}
        />
        <TextInput
          value={query}
          onChange={setQuery}
          placeholder={tab === "icons" ? t("Search icons...") : t("Search emoji...")}
          style={{ flex: 1, minWidth: 0 }}
        />
      </div>

      <div className={styles.gridArea} data-scroll-inset>
        {empty ? (
          <p className={styles.empty}>{t("No icons match")}</p>
        ) : (
          <div className={styles.grid}>
            {tab === "icons"
              ? iconNames.map((name) => {
                  const Glyph = CWD_ICON_MAP[name];
                  return (
                    <Tooltip key={name} content={name}>
                      <button
                        type="button"
                        aria-label={name}
                        aria-pressed={current === name}
                        onClick={() => saver.set(name)}
                        className={[styles.tile, current === name ? styles.tileActive : ""]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        {Glyph ? <Glyph size={17} strokeWidth={1.8} /> : null}
                      </button>
                    </Tooltip>
                  );
                })
              : emojiOptions.map((option) => {
                  const value = encodeEmojiValue(option.emoji);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-label={option.label}
                      aria-pressed={current === value}
                      onClick={() => saver.set(value)}
                      className={[styles.tile, current === value ? styles.tileActive : ""]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {option.emoji}
                    </button>
                  );
                })}
          </div>
        )}
      </div>
    </div>
  );
}
