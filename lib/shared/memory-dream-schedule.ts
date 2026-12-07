import { Cron } from "croner";

export const MEMORY_DREAM_RHYTHMS = ["off", "manual", "scheduled"] as const;

export type MemoryDreamRhythm = (typeof MEMORY_DREAM_RHYTHMS)[number];

export const DEFAULT_MEMORY_DREAM_RHYTHM: MemoryDreamRhythm = "manual";

export const DEFAULT_MEMORY_DREAM_CRON = "0 4 * * 0";

export interface MemoryDreamSchedule {
  enabled: boolean;
  rhythm: MemoryDreamRhythm;
  cron: string;
}

export function isMemoryDreamRhythm(value: unknown): value is MemoryDreamRhythm {
  return typeof value === "string" && (MEMORY_DREAM_RHYTHMS as readonly string[]).includes(value);
}

export function nextMemoryDreamAt(schedule: MemoryDreamSchedule, now: Date, timezone: string): Date | null {
  if (!schedule.enabled || schedule.rhythm !== "scheduled") return null;
  try {
    return new Cron(schedule.cron, { timezone }).nextRun(now);
  } catch {
    return null;
  }
}

export function memoryDreamCronAccepted(cron: string, timezone: string): boolean {
  if (cron.trim() === "") return false;
  try {
    return new Cron(cron, { timezone }).nextRun() !== null;
  } catch {
    return false;
  }
}
