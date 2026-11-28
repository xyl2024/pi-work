"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewNameBadge } from "@/components/main-view/MainViewNameBadge";
import { PrimaryButton } from "@/components/settings/controls";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import { filterMemoryFiles } from "@/lib/shared/memory-main-view";
import {
  reloadMemoryFiles,
  selectMemoryFile,
  startMemoryCategoryDraft,
  useMemoryPanel,
} from "@/lib/client/memory-panel";

export function MemoryList({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { t } = useI18n();
  const { view } = useMemoryPanel();
  const { loaded, loadError, disabled, files, selectedFile } = view;
  const [query, setQuery] = useState("");

  const visible = useMemo(() => filterMemoryFiles(files, query), [files, query]);
  const canCreate = loaded && loadError === null && !disabled;

  return (
    <MainViewContainer>
      <MainViewHeader
        title={t("Memory management")}
        count={files.length > 0 ? t("{n} categories", { n: files.length }) : null}
        onNew={canCreate ? () => void startMemoryCategoryDraft() : null}
        newLabel={t("New category")}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: t("Search memory files..."),
        }}
      />
      <MainViewList
        ids={visible.map((entry) => entry.file)}
        selectedId={selectedFile}
        onSelect={selectMemoryFile}
        listState={{
          loaded: mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: files.length,
          visibleCount: visible.length,
          query,
        }}
        onRetry={reloadMemoryFiles}
        onClearSearch={() => setQuery("")}
        empty={
          disabled ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "var(--space-2)",
              }}
            >
              <span>{t("Memory is disabled")}</span>
              <span>{t("Turn memory on in settings to see and edit memory files here.")}</span>
              <PrimaryButton onClick={onOpenSettings}>{t("Open in settings")}</PrimaryButton>
            </div>
          ) : (
            t("No memory files yet.")
          )
        }
        rows={visible.map((entry) => (
          <MainViewListRow
            key={entry.file}
            id={entry.file}
            name={entry.file}
            mono
            nameSuffix={entry.isIndex ? <MainViewNameBadge>{t("Index")}</MainViewNameBadge> : null}
            description={entry.description !== "" ? entry.description : null}
          />
        ))}
      />
    </MainViewContainer>
  );
}
