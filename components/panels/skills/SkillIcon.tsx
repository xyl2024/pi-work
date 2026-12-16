"use client";

import styles from "./skills.module.css";

export function SkillIcon({ name, size = 20 }: { name: string; size?: number }) {
  const initial = name.trim().slice(0, 1).toUpperCase();
  return (
    <span
      aria-hidden="true"
      data-skill-icon
      className={styles.skillIcon}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.52) }}
    >
      {initial}
    </span>
  );
}
