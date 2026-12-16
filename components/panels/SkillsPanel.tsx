"use client";

import { useEffect, useRef } from "react";
import { clearSkillSelection, skillsPanel, useSkillsPanel } from "@/lib/client/skills-panel";
import { MainViewMasterDetail } from "./MainViewMasterDetail";
import { SkillsList } from "./skills/SkillsList";
import { SkillDetailPage } from "./skills/SkillDetailPage";
import { SkillsOverview } from "./skills/SkillsOverview";

export function SkillsPanel({
  cwd,
  onExit,
  visible = true,
}: {
  cwd: string | null;
  onExit?: () => void;
  visible?: boolean;
}) {
  const { view } = useSkillsPanel();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    skillsPanel.open(cwd);
  }, [cwd]);

  const { selectedFilePath } = view;

  if (selectedFilePath === null) {
    return (
      <MainViewMasterDetail
        containerRef={containerRef}
        titleKey={null}
        onBack={onExit ?? null}
        full={<SkillsOverview />}
        list={null}
        detail={() => null}
        hasDetail={false}
        onClearDetail={clearSkillSelection}
        onExit={onExit}
        visible={visible}
        focusKey=""
      />
    );
  }

  return (
    <MainViewMasterDetail
      containerRef={containerRef}
      titleKey={null}
      onBack={clearSkillSelection}
      list={<SkillsList />}
      detail={(onBack) => <SkillDetailPage key={selectedFilePath} filePath={selectedFilePath} onBack={onBack} />}
      hasDetail
      onClearDetail={clearSkillSelection}
      onExit={onExit}
      visible={visible}
      focusKey={selectedFilePath}
    />
  );
}
