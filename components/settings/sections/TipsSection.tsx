"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import { DEFAULT_TIP_KEYS, TIP_MAX_LENGTH, TIPS_MAX_COUNT } from "@/lib/shared/useful-tips";
import { SettingsGroup, SettingsNote, SettingsRow } from "../rows";
import { DangerButton, SecondaryButton, TextInput } from "../controls";

export function TipsSection({
  config,
  apply,
}: {
  config: PiWorkConfig;
  apply: (computeNext: (prev: PiWorkConfig) => PiWorkConfig) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const customized = config.tips !== null;
  const [items, setItems] = useState<string[]>(() => config.tips ?? []);
  const [adding, setAdding] = useState(false);
  const [addingValue, setAddingValue] = useState("");

  useEffect(() => {
    setItems(config.tips ?? []);
  }, [config.tips]);

  const commit = (next: string[]) => {
    const deduped: string[] = [];
    for (const item of next) {
      const trimmed = item.trim();
      if (trimmed && !deduped.includes(trimmed)) deduped.push(trimmed);
    }
    setItems(deduped);
    void apply((prev) => ({ ...prev, tips: deduped }));
  };

  const removeAt = (index: number) => {
    commit(items.filter((_, i) => i !== index));
  };

  const blurAt = (index: number, value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      removeAt(index);
      return;
    }
    if (trimmed !== items[index]) {
      commit(items.map((item, i) => (i === index ? trimmed : item)));
    }
  };

  const blurAdding = () => {
    const trimmed = addingValue.trim();
    setAdding(false);
    setAddingValue("");
    if (trimmed) commit([...items, trimmed]);
  };

  const startCustomizing = () => {
    setItems([]);
    void apply((prev) => ({ ...prev, tips: [] }));
  };

  const rows = customized ? items : DEFAULT_TIP_KEYS;

  return (
    <SettingsGroup>
      <SettingsRow
        title={t("Useful tips")}
        description={t("Short guides shown in the center of an empty session.")}
        stacked
      >
        {!customized && (
          <SecondaryButton onClick={startCustomizing}>{t("Customize")}</SecondaryButton>
        )}
      </SettingsRow>
      {!customized && (
        <SettingsNote>
          {t("Built-in tips are shown. Customizing replaces them with your own list.")}
        </SettingsNote>
      )}
      {rows.map((item, index) => (
        <TipRow
          key={`${index}:${item}`}
          value={customized ? item : t(item)}
          disabled={!customized}
          maxLength={TIP_MAX_LENGTH}
          placeholder={t("Tip text")}
          onCommit={(value) => blurAt(index, value)}
          onRemove={() => removeAt(index)}
        />
      ))}
      {customized && adding && (
        <TipRow
          value={addingValue}
          maxLength={TIP_MAX_LENGTH}
          placeholder={t("Tip text")}
          onCommit={blurAdding}
          onRemove={() => {
            setAdding(false);
            setAddingValue("");
          }}
        />
      )}
      {customized && !adding && items.length < TIPS_MAX_COUNT && (
        <SecondaryButton
          onClick={() => {
            setAdding(true);
            setAddingValue("");
          }}
        >
          {t("Add tip")}
        </SecondaryButton>
      )}
    </SettingsGroup>
  );
}

function TipRow({
  value,
  onCommit,
  onRemove,
  disabled,
  maxLength,
  placeholder,
}: {
  value: string;
  onCommit: (value: string) => void;
  onRemove: () => void;
  disabled?: boolean;
  maxLength: number;
  placeholder: string;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ flex: 1 }}>
        <TextInput
          value={draft}
          onChange={setDraft}
          disabled={disabled}
          maxLength={maxLength}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onCommit(draft);
          }}
        />
      </div>
      <DangerButton
        ariaLabel={t("Delete")}
        title={t("Delete")}
        onClick={() => {
          setFocused(false);
          onRemove();
        }}
      >
        {t("Delete")}
      </DangerButton>
    </div>
  );
}
