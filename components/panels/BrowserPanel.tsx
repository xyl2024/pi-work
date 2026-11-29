"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "../ui/Tooltip";
import { ExternalLink, RotateCw } from "lucide-react";
import { normalizeBrowserUrl } from "@/lib/shared/browser-url";
import styles from "./BrowserPanel.module.css";

interface BrowserPanelMemory {
  draft: string;
  errorKey: string | null;
  loadedUrl: string | null;
  loadSeq: number;
}

const memory: BrowserPanelMemory = {
  draft: "",
  errorKey: null,
  loadedUrl: null,
  loadSeq: 0,
};

function load(url: string): void {
  memory.loadedUrl = url;
  memory.loadSeq += 1;
  memory.errorKey = null;
}

const listeners = new Set<() => void>();

export function loadBrowserUrl(url: string): void {
  load(url);
  for (const listener of listeners) listener();
}

export function subscribeBrowserPanel(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function BrowserPanel() {
  const { t } = useI18n();
  const [draft, setDraft] = useState(memory.draft);
  const [errorKey, setErrorKey] = useState(memory.errorKey);
  const [loadedUrl, setLoadedUrl] = useState(memory.loadedUrl);
  const [loadSeq, setLoadSeq] = useState(memory.loadSeq);

  useEffect(
    () =>
      subscribeBrowserPanel(() => {
        setDraft(memory.draft);
        setErrorKey(memory.errorKey);
        setLoadedUrl(memory.loadedUrl);
        setLoadSeq(memory.loadSeq);
      }),
    [],
  );

  function submit(): void {
    const result = normalizeBrowserUrl(draft, window.location.origin);
    if (!result.ok) {
      memory.draft = draft;
      memory.errorKey = result.errorKey;
      setErrorKey(result.errorKey);
      return;
    }
    memory.draft = result.url;
    setDraft(result.url);
    load(result.url);
    setLoadedUrl(result.url);
    setLoadSeq(memory.loadSeq);
  }

  function refresh(): void {
    if (!loadedUrl) return;
    load(loadedUrl);
    setLoadSeq(memory.loadSeq);
  }

  function openExternal(): void {
    if (loadedUrl) window.open(loadedUrl, "_blank", "noopener");
  }

  return (
    <div className="flex h-full flex-col">
      <div className={styles.bar}>
        <input
          className={styles.address}
          type="text"
          value={draft}
          spellCheck={false}
          placeholder={t("Enter an address")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
        />
        <Tooltip content={t("Reload page")}>
          <button
            type="button"
            className={styles.iconButton}
            disabled={!loadedUrl}
            aria-label={t("Reload page")}
            onClick={refresh}
          >
            <RotateCw size={16} />
          </button>
        </Tooltip>
        <Tooltip content={t("Open in system browser")}>
          <button
            type="button"
            className={styles.iconButton}
            disabled={!loadedUrl}
            aria-label={t("Open in system browser")}
            onClick={openExternal}
          >
            <ExternalLink size={16} />
          </button>
        </Tooltip>
      </div>
      {errorKey !== null && <p className={styles.error}>{t(errorKey)}</p>}
      <div className={styles.page}>
        {loadedUrl !== null && (
          <iframe
            key={`${loadedUrl}#${loadSeq}`}
            src={loadedUrl}
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
            referrerPolicy="no-referrer"
            title={t("Browser")}
          />
        )}
      </div>
    </div>
  );
}
