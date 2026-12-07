"use client";

import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";
import { SecondaryButton, Select, TextArea, TextInput, Field } from "@/components/settings/controls";
import { ExternalLinkIcon, TrashIcon } from "@/components/ui/icons";
import {
  MEMORY_BODY_MAX,
  MEMORY_SUMMARY_MAX,
  type MemoryNoteDraft,
  type MemoryNoteDraftProblem,
  type MemoryNoteState,
} from "@/lib/shared/memory-note";
import type { MemoryNoteSourceRef } from "@/lib/shared/memory-view";
import { memoryStateColor, useMemoryScopeLabel, useMemoryStateLabel } from "./memory-labels";
import styles from "./memory.module.css";

export interface MemoryNoteFormProps {
  draft: MemoryNoteDraft;
  onChange: (patch: Partial<MemoryNoteDraft>) => void;
  problems: readonly MemoryNoteDraftProblem[];
  scopeOptions: readonly string[];
  sources?: readonly MemoryNoteSourceRef[];
  onOpenSession?: (sessionId: string) => void;
}

const STATE_ORDER: readonly MemoryNoteState[] = ["verified", "unverified", "refuted"];

export function MemoryNoteForm({
  draft,
  onChange,
  problems,
  scopeOptions,
  sources = [],
  onOpenSession,
}: MemoryNoteFormProps) {
  const { t } = useI18n();
  const scopeLabel = useMemoryScopeLabel();
  const stateLabel = useMemoryStateLabel();
  const hasProblem = (problem: MemoryNoteDraftProblem) => problems.includes(problem);

  const setSource = (index: number, value: string) => {
    onChange({ sources: draft.sources.map((source, at) => (at === index ? value : source)) });
  };
  const removeSource = (index: number) => {
    onChange({ sources: draft.sources.filter((_, at) => at !== index) });
  };

  return (
    <div className={styles.form}>
      <Field
        label={t("Title")}
        error={hasProblem("title") ? t("A note needs a title") : undefined}
      >
        <TextInput value={draft.title} onChange={(title) => onChange({ title })} />
      </Field>
      <Field
        label={t("Summary")}
        error={hasProblem("summary") ? t("A note needs a summary") : undefined}
        hint={t("What this note predicts, at most {n} characters", { n: MEMORY_SUMMARY_MAX })}
      >
        <TextInput
          value={draft.summary}
          onChange={(summary) => onChange({ summary })}
          maxLength={MEMORY_SUMMARY_MAX}
        />
      </Field>
      <div className={styles.fields}>
        <Field label={t("Scope")} error={hasProblem("scope") ? t("Pick a scope") : undefined}>
          <Select
            required
            value={draft.scope}
            onChange={(scope) => onChange({ scope })}
            options={scopeOptions.map((scope) => ({ value: scope, label: scopeLabel(scope) }))}
          />
        </Field>
        <Field label={t("State")}>
          <Select
            required
            value={draft.state}
            onChange={(state) => onChange({ state: state as MemoryNoteState })}
            options={STATE_ORDER.map((state) => ({ value: state, label: stateLabel(state) }))}
          />
        </Field>
        <Field
          label={t("Checked")}
          error={hasProblem("checked") ? t("Use a date like 2026-12-06") : undefined}
        >
          <TextInput
            mono
            value={draft.checked ?? ""}
            onChange={(checked) => onChange({ checked: checked.trim() === "" ? null : checked })}
            placeholder="2026-12-06"
          />
        </Field>
      </div>
      {draft.sources.length === 0 && (
        <span className={styles.hint}>{t("A note without sources stays unverified")}</span>
      )}
      <Field label={t("Sources")}>
        <div className={styles.sources}>
          {draft.sources.map((source, index) => {
            const ref = sources.find((candidate) => candidate.raw === source);
            return (
              <div key={index} className={styles.sourceRow}>
                <TextInput
                  mono
                  value={source}
                  onChange={(value) => setSource(index, value)}
                  placeholder={t("sessionId:entryId")}
                />
                {ref !== undefined && onOpenSession !== undefined && ref.resolvable && (
                  <Tooltip content={t("Open the session this note came from")}>
                    <button
                      type="button"
                      aria-label={t("Open the session this note came from")}
                      className={styles.sourceLink}
                      style={{ flex: "none", color: memoryStateColor("verified") }}
                      onClick={() => onOpenSession(ref.sessionId)}
                    >
                      <ExternalLinkIcon size={12} />
                    </button>
                  </Tooltip>
                )}
                {ref !== undefined && !ref.resolvable && (
                  <span className={`${styles.hint} ${styles.sourceMissing}`}>
                    {t("Session not found")}
                  </span>
                )}
                <Tooltip content={t("Remove source")}>
                  <button
                    type="button"
                    aria-label={t("Remove source")}
                    className={styles.sourceLink}
                    style={{ flex: "none", color: "var(--text-dim)" }}
                    onClick={() => removeSource(index)}
                  >
                    <TrashIcon size={12} />
                  </button>
                </Tooltip>
              </div>
            );
          })}
          <SecondaryButton onClick={() => onChange({ sources: [...draft.sources, ""] })}>
            {t("Add source")}
          </SecondaryButton>
        </div>
      </Field>
      <label className={styles.hint} style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
        <input
          type="checkbox"
          checked={draft.pinned}
          onChange={(event) => onChange({ pinned: event.target.checked })}
        />
        {t("Pinned to the top of the digest")}
      </label>
      <Field label={t("Body")} hint={t("Markdown, at most {n} characters, never injected", { n: MEMORY_BODY_MAX })}>
        <TextArea
          mono
          value={draft.body}
          onChange={(body) => onChange({ body })}
          style={{ minHeight: 220 }}
        />
      </Field>
    </div>
  );
}
