"use client";

import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { Field, SecondaryButton, TextInput } from "@/components/settings/controls";
import { setCwdAlias, useCwdAlias } from "@/hooks/cwdAliasStore";
import { useInstantSave } from "@/hooks/useInstantSave";
import { basenameOf } from "@/lib/shared/cwd-basename";
import styles from "../CwdSettingsPanel.module.css";

const ALIAS_MAX_LENGTH = 100;

export function AliasSection({ cwd }: { cwd: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const stored = useCwdAlias(cwd) ?? "";

  const alias = useInstantSave<string>({
    initial: stored,
    stored,
    write: async (value) => {
      const ok = await setCwdAlias(cwd, value.trim().length === 0 ? null : value);
      if (!ok) throw new Error(t("Failed to save the alias"));
    },
    report: (error) => {
      toast.show({
        kind: "error",
        message:
          error instanceof Error && error.message
            ? error.message
            : t("Failed to save the alias"),
      });
    },
  });

  const atLimit = alias.value.length >= ALIAS_MAX_LENGTH;

  return (
    <div className={styles.section}>
      <Field
        label={t("Project alias")}
        hint={
          atLimit
            ? `${ALIAS_MAX_LENGTH}/${ALIAS_MAX_LENGTH}`
            : t("Leave empty to clear the alias")
        }
      >
        <TextInput
          value={alias.value}
          onChange={alias.set}
          placeholder={basenameOf(cwd)}
          maxLength={ALIAS_MAX_LENGTH}
        />
      </Field>
      <div>
        <SecondaryButton onClick={() => alias.set("")} disabled={alias.value.length === 0}>
          {t("Clear alias")}
        </SecondaryButton>
      </div>
    </div>
  );
}
