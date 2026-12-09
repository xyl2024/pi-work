"use client";

import { useEffect, useMemo, useRef } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { Field, SecondaryButton, TextInput } from "@/components/settings/controls";
import { setCwdAlias, useCwdAlias } from "@/hooks/cwdAliasStore";
import { useInstantSaveValue } from "@/hooks/useInstantSave";
import { createInstantSave } from "@/lib/client/instant-save";
import { basenameOf } from "@/lib/shared/cwd-basename";
import styles from "../CwdSettingsPanel.module.css";

const ALIAS_MAX_LENGTH = 100;

export function AliasSection({ cwd }: { cwd: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const stored = useCwdAlias(cwd) ?? "";

  const initial = useRef(stored);
  const translate = useRef(t);
  translate.current = t;
  const notify = useRef(toast);
  notify.current = toast;

  const saver = useMemo(
    () =>
      createInstantSave<string>({
        initial: initial.current,
        write: async (value) => {
          const ok = await setCwdAlias(cwd, value.trim().length === 0 ? null : value);
          if (!ok) throw new Error(translate.current("Failed to save the alias"));
        },
        report: (error) => {
          notify.current.show({
            kind: "error",
            message:
              error instanceof Error && error.message
                ? error.message
                : translate.current("Failed to save the alias"),
          });
        },
      }),
    [cwd],
  );

  const snapshot = useInstantSaveValue(saver);

  useEffect(() => () => saver.dispose(), [saver]);

  useEffect(() => {
    if (snapshot.status !== "idle") return;
    if (snapshot.value !== snapshot.confirmed) return;
    if (snapshot.value === stored) return;
    saver.reset(stored);
  }, [saver, snapshot, stored]);

  const atLimit = snapshot.value.length >= ALIAS_MAX_LENGTH;

  return (
    <div className={styles.section}>
      <Field
        label={t("Project alias")}
        hint={t("Leave empty to clear the alias")}
        error={atLimit ? t("Alias must be at most 100 characters") : undefined}
      >
        <TextInput
          value={snapshot.value}
          onChange={(value) => saver.set(value)}
          placeholder={basenameOf(cwd)}
          maxLength={ALIAS_MAX_LENGTH}
          invalid={atLimit}
        />
      </Field>
      <div>
        <SecondaryButton onClick={() => saver.set("")} disabled={snapshot.value.length === 0}>
          {t("Clear alias")}
        </SecondaryButton>
      </div>
    </div>
  );
}
