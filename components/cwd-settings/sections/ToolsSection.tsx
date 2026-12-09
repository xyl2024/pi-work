"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { SecondaryButton } from "@/components/settings/controls";
import { useInstantSaveValue } from "@/hooks/useInstantSave";
import { createInstantSave } from "@/lib/client/instant-save";
import type { ToolSelection } from "@/lib/shared/types";
import { DEFAULT_CWD_TOOL_NAMES } from "@/lib/shared/tool-selection";
import { ToolChecklist, type ToolOption } from "./ToolChecklist";
import styles from "./ToolsSection.module.css";

type CatalogState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; tools: ToolOption[]; selection: ToolSelection };

function parseTools(body: unknown): ToolOption[] {
  const available = (body as { data?: { available?: unknown } } | null)?.data?.available;
  if (!Array.isArray(available)) return [];
  const tools: ToolOption[] = [];
  for (const entry of available) {
    const tool = entry as { name?: unknown; description?: unknown } | null;
    if (typeof tool?.name !== "string" || tool.name.length === 0) continue;
    tools.push({
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description : null,
    });
  }
  return tools;
}

function parseSelection(body: unknown): ToolSelection {
  const selection = (body as { selection?: unknown } | null)?.selection;
  if (selection === "all") return "all";
  if (!Array.isArray(selection)) return [...DEFAULT_CWD_TOOL_NAMES];
  return selection.filter((name): name is string => typeof name === "string" && name.length > 0);
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error("request failed");
  return response.json();
}

async function loadCatalog(cwd: string): Promise<{ tools: ToolOption[]; selection: ToolSelection }> {
  const [toolsBody, selectionBody] = await Promise.all([
    fetch("/api/agent/tools", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd }),
    }).then(readJson),
    fetch(`/api/cwd-tools?cwd=${encodeURIComponent(cwd)}`).then(readJson),
  ]);
  return { tools: parseTools(toolsBody), selection: parseSelection(selectionBody) };
}

function selectionEquals(a: ToolSelection, b: ToolSelection): boolean {
  if (a === "all" || b === "all") return a === b;
  if (a.length !== b.length) return false;
  const seen = new Set(a);
  return b.every((name) => seen.has(name));
}

export function ToolsSection({ cwd }: { cwd: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<CatalogState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadCatalog(cwd).then(
      (result) => {
        if (!cancelled) setState({ status: "ready", ...result });
      },
      () => {
        if (!cancelled) setState({ status: "error" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [cwd, attempt]);

  if (state.status === "loading") {
    return <p className={styles.message}>{t("Loading...")}</p>;
  }

  if (state.status === "error" || state.tools.length === 0) {
    const failed = state.status === "error";
    return (
      <div className={styles.status}>
        <p className={styles.message}>{failed ? t("Failed to load tools") : t("No tools available")}</p>
        <SecondaryButton onClick={retry}>{t("Retry")}</SecondaryButton>
      </div>
    );
  }

  return (
    <div className={styles.section}>
      <ToolsChecklistEditor cwd={cwd} tools={state.tools} initialSelection={state.selection} />
    </div>
  );
}

function ToolsChecklistEditor({
  cwd,
  tools,
  initialSelection,
}: {
  cwd: string;
  tools: ToolOption[];
  initialSelection: ToolSelection;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const initial = useRef(initialSelection);
  const translate = useRef(t);
  translate.current = t;
  const notify = useRef(toast);
  notify.current = toast;

  const saver = useMemo(
    () =>
      createInstantSave<ToolSelection>({
        initial: initial.current,
        equals: selectionEquals,
        write: async (value) => {
          const response = await fetch("/api/cwd-tools", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cwd, selection: value }),
          });
          if (!response.ok) throw new Error(translate.current("Failed to save the default tools"));
          window.dispatchEvent(new CustomEvent("cwd-tools-changed", { detail: { cwd } }));
        },
        report: (error) => {
          notify.current.show({
            kind: "error",
            message:
              error instanceof Error && error.message
                ? error.message
                : translate.current("Failed to save the default tools"),
          });
        },
      }),
    [cwd],
  );

  const snapshot = useInstantSaveValue(saver);

  useEffect(() => () => saver.dispose(), [saver]);

  return <ToolChecklist tools={tools} selection={snapshot.value} onChange={saver.set} />;
}
