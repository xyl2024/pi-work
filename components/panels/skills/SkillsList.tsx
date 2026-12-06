"use client";

import { useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList, type MainViewListGroup } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import { filterSkills, groupSkills } from "@/lib/shared/skills";
import {
  reloadSkills,
  selectSkill,
  setSkillsQuery,
  toggleSkillInvocation,
  useSkillsPanel,
} from "@/lib/client/skills-panel";
import { ManualCallBadge } from "./ManualCallBadge";

export function SkillsList() {
  const { t } = useI18n();
  const { view } = useSkillsPanel();
  const { cwd, skills, loaded, loadError, query, selectedFilePath, toggleBusy } = view;

  const groups = useMemo(() => groupSkills(filterSkills(skills, query)), [skills, query]);
  const visibleCount = useMemo(
    () => groups.reduce((total, group) => total + group.skills.length, 0),
    [groups],
  );

  const listGroups: MainViewListGroup[] = groups.map(({ group, skills: groupSkills }) => ({
    key: group,
    title: t(group),
    count: groupSkills.length,
    ids: groupSkills.map((skill) => skill.filePath),
    rows: groupSkills.map((skill) => (
      <MainViewListRow
        key={skill.filePath}
        id={skill.filePath}
        name={skill.name}
        mono
        tooltip={skill.description || skill.name}
        trailing={
          skill.disableModelInvocation ? (
            <ManualCallBadge />
          ) : (
            <ToggleSwitch
              size="sm"
              on
              disabled={toggleBusy.includes(skill.filePath)}
              label={t("Disable")}
              onChange={() => void toggleSkillInvocation(skill.filePath, true)}
            />
          )
        }
      />
    )),
  }));

  return (
    <MainViewContainer>
      <MainViewHeader
        title={t("Skills")}
        count={skills.length > 0 ? t("{n} skills", { n: skills.length }) : null}
        search={{
          value: query,
          onChange: setSkillsQuery,
          placeholder: t("Search skills..."),
        }}
      />
      <MainViewList
        selectedId={selectedFilePath}
        onSelect={selectSkill}
        groups={listGroups}
        listState={{
          loaded: cwd === null || mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: skills.length,
          visibleCount,
          query,
        }}
        onRetry={reloadSkills}
        onClearSearch={() => setSkillsQuery("")}
        empty={t("No skills found")}
      />
    </MainViewContainer>
  );
}
