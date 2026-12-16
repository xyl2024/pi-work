"use client";

import { useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList, type MainViewListGroup } from "@/components/main-view/MainViewList";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import { filterSkills, groupSkills } from "@/lib/shared/skills";
import { reloadSkills, selectSkill, setSkillsQuery, useSkillsPanel } from "@/lib/client/skills-panel";
import { SkillIcon } from "./SkillIcon";
import styles from "./skills.module.css";

export function SkillsOverview() {
  const { t } = useI18n();
  const { view } = useSkillsPanel();
  const { cwd, skills, loaded, loadError, query } = view;

  const groups = useMemo(() => groupSkills(filterSkills(skills, query)), [skills, query]);
  const visibleCount = useMemo(() => groups.reduce((total, group) => total + group.skills.length, 0), [groups]);

  const listGroups: MainViewListGroup[] = groups.map(({ group, skills: groupSkills }) => ({
    key: group,
    title: t(group),
    count: groupSkills.length,
    ids: groupSkills.map((skill) => skill.filePath),
    rows: (
      <div className={styles.cardGrid}>
        {groupSkills.map((skill) => (
          <button
            key={skill.filePath}
            type="button"
            data-skill-card={skill.filePath}
            data-hit
            data-hit-surface
            className={styles.card}
            onClick={() => selectSkill(skill.filePath)}
          >
            <span className={styles.cardHead}>
              <SkillIcon name={skill.name} size={28} />
              <span className={styles.cardName}>{skill.name}</span>
            </span>
            <span className={styles.cardDescription}>{skill.description}</span>
          </button>
        ))}
      </div>
    ),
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
        selectedId={null}
        onSelect={selectSkill}
        groups={listGroups}
        ariaLabel={t("Skills")}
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
