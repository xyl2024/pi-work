"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "../ui/Tooltip";
import { ExternalLink, RotateCw } from "lucide-react";
import {
  getBrowserPanelMemory,
  loadBrowserUrl,
  setBrowserPanelDraft,
  subscribeBrowserPanel,
  submitBrowserPanelDraft,
} from "@/lib/client/browser-panel-store";
import styles from "./BrowserPanel.module.css";

export function BrowserPanel() {
  const { t } = useI18n();
  const memory = useSyncExternalStore(subscribeBrowserPanel, getBrowserPanelMemory);

  function submit(): void {
    submitBrowserPanelDraft(memory.draft, window.location.origin);
  }

  function refresh(): void {
    if (memory.loadedUrl) loadBrowserUrl(memory.loadedUrl);
  }

  function openExternal(): void {
    if (memory.loadedUrl) window.open(memory.loadedUrl, "_blank", "noopener");
  }

  return (
    <div className="flex h-full flex-col">
      <div className={styles.bar}>
        <input
          className={styles.address}
          type="text"
          value={memory.draft}
          spellCheck={false}
          placeholder={t("Enter an address")}
          onChange={(e) => setBrowserPanelDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
        />
        <Tooltip content={t("Reload page")}>
          <button
            type="button"
            className={styles.iconButton}
            disabled={!memory.loadedUrl}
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
            disabled={!memory.loadedUrl}
            aria-label={t("Open in system browser")}
            onClick={openExternal}
          >
            <ExternalLink size={16} />
          </button>
        </Tooltip>
      </div>
      {memory.errorKey !== null && <p className={styles.error}>{t(memory.errorKey)}</p>}
      <div className={styles.page}>
        {memory.loadedUrl !== null && (
          <iframe
            key={`${memory.loadedUrl}#${memory.loadSeq}`}
            src={memory.loadedUrl}
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
            referrerPolicy="no-referrer"
            title={t("Browser")}
          />
        )}
      </div>
    </div>
  );
}
