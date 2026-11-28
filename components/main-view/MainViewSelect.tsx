"use client";

import styles from "./main-view.module.css";

export interface MainViewSelectOption {
  value: string;
  label: string;
}

export interface MainViewSelectProps {
  label: string;
  value: string;
  options: readonly MainViewSelectOption[];
  onChange: (value: string) => void;
}

export function MainViewSelect({ label, value, options, onChange }: MainViewSelectProps) {
  return (
    <select
      aria-label={label}
      className={styles.select}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
