import { Cron } from "croner";
import type { Locale } from "@/lib/shared/i18n-dict";

const WEEKDAY_NAMES: Record<Locale, readonly string[]> = {
  zh: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function parseDowList(dow: string): number[] {
  if (dow === "*") return [...DAY_ORDER];
  const set = new Set<number>();
  for (const part of dow
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (part.includes("-")) {
      const [lo, hi] = part.split("-").map(Number);
      if (Number.isInteger(lo) && Number.isInteger(hi) && lo >= 0 && hi <= 7 && lo <= hi) {
        for (let i = lo; i <= hi; i++) set.add(i % 7);
      }
    } else {
      const n = Number(part);
      if (Number.isInteger(n) && n >= 0 && n <= 7) set.add(n % 7);
    }
  }
  return DAY_ORDER.filter((d) => set.has(d));
}

export interface CronDescription {
  readable: boolean;
  text: string;
}

function joinNames(locale: Locale, days: number[]): string {
  const names = days.map((d) => WEEKDAY_NAMES[locale][d]);
  return locale === "zh" ? names.join("、") : names.join(", ");
}

export function describeCron(cron: string, locale: Locale = "zh"): CronDescription {
  const human = cronHumanize(cron, locale);
  return { readable: human !== cron.trim(), text: human };
}

export function isOnceCron(cron: string): boolean {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 7) return false;
  const [sec, min, hour, dom, mon, dow, year] = parts;
  return sec === "0" && dow === "*" && /^\d{4}$/.test(year) && isInt(min) && isInt(hour) && isInt(dom) && isInt(mon);
}

export function isOnceTaskDone(task: { cron: string; nextRunAt: number | null; lastRunAt: number | null }): boolean {
  return isOnceCron(task.cron) && task.nextRunAt === null && task.lastRunAt !== null;
}

export function cronNextRuns(cron: string, count: number, timezone?: string, from?: Date): number[] {
  try {
    const schedule = new Cron(cron, timezone ? { timezone } : undefined);
    const out: number[] = [];
    let cursor = from ?? new Date();
    for (let i = 0; i < count; i++) {
      const next = schedule.nextRun(cursor);
      if (!next) break;
      out.push(next.getTime());
      cursor = next;
    }
    return out;
  } catch {
    return [];
  }
}

function cronHumanize(cron: string, locale: Locale): string {
  const parts = cron.trim().split(/\s+/);
  const zh = locale === "zh";

  if (parts.length === 7) {
    const [sec, min, hour, dom, mon, dow, year] = parts;
    if (sec === "0" && dow === "*" && /^\d{4}$/.test(year) && isInt(min) && isInt(hour) && isInt(dom) && isInt(mon)) {
      const d = new Date(Number(year), Number(mon) - 1, Number(dom), Number(hour), Number(min));
      if (!Number.isNaN(d.getTime())) {
        return zh
          ? `一次性 · ${year}年${Number(mon)}月${Number(dom)}日 ${pad(hour)}:${pad(min)}`
          : `once · ${year}-${pad(mon)}-${pad(dom)} ${pad(hour)}:${pad(min)}`;
      }
    }
    return cron;
  }

  if (parts.length !== 5) return cron;

  const [min, hour, dom, mon, dow] = parts;

  if (min === "*" && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    return zh ? "每分钟" : "every minute";
  }

  if (min === "0" && hour === "*" && dom === "*" && mon === "*" && dow === "*") return zh ? "每小时整点" : "every hour";
  if (min === "0" && hour === "0" && dom === "*" && mon === "*" && dow === "*")
    return zh ? "每天 00:00" : "daily at 00:00";
  if (
    min === "0" &&
    hour === "0" &&
    dom === "*" &&
    mon === "*" &&
    (dow === "1" || dow === "1-5" || dow === "MON-FRI")
  ) {
    if (dow === "1") return zh ? "每周一" : "every Monday";
    return zh ? "每个工作日" : "every weekday";
  }

  if (isInt(min) && isInt(hour) && dom === "*" && mon === "*" && dow === "*") {
    return zh ? `每天 ${pad(hour)}:${pad(min)}` : `daily at ${pad(hour)}:${pad(min)}`;
  }

  if (isInt(min) && isInt(hour) && dom === "*" && mon === "*" && dow === "1-5") {
    return zh ? `每个工作日 ${pad(hour)}:${pad(min)}` : `every weekday at ${pad(hour)}:${pad(min)}`;
  }

  if (isInt(min) && isInt(hour) && dom === "*" && mon === "*") {
    const days = parseDowList(dow);
    if (days.length > 0) {
      return zh
        ? `每${joinNames(locale, days)} ${pad(hour)}:${pad(min)}`
        : `every ${joinNames(locale, days)} at ${pad(hour)}:${pad(min)}`;
    }
  }

  if (min.startsWith("*/") && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    return zh ? `每 ${min.slice(2)} 分钟` : `every ${min.slice(2)} minutes`;
  }

  if (min === "0" && hour.startsWith("*/") && dom === "*" && mon === "*") {
    const n = hour.slice(2);
    if (dow === "*") return zh ? `每 ${n} 小时` : `every ${n} hours`;
    const days = parseDowList(dow);
    if (days.length > 0) {
      return zh ? `每 ${n} 小时（${joinNames(locale, days)}）` : `every ${n} hours (${joinNames(locale, days)})`;
    }
  }

  return cron;
}

function isInt(s: string): boolean {
  return /^\d{1,2}$/.test(s);
}

function pad(s: string): string {
  return s.padStart(2, "0");
}
