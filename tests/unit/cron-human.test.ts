import { describe, expect, it } from "vitest";
import { cronNextRuns, describeCron, isOnceCron, isOnceTaskDone } from "@/lib/shared/cron-human";

const readable: Array<[string, string, string]> = [
  ["* * * * *", "每分钟", "every minute"],
  ["0 * * * *", "每小时整点", "every hour"],
  ["0 0 * * *", "每天 00:00", "daily at 00:00"],
  ["0 0 * * 1", "每周一", "every Monday"],
  ["0 0 * * 1-5", "每个工作日", "every weekday"],
  ["0 0 * * MON-FRI", "每个工作日", "every weekday"],
  ["0 9 * * *", "每天 09:00", "daily at 09:00"],
  ["30 8 * * 1-5", "每个工作日 08:30", "every weekday at 08:30"],
  ["0 8 * * 1,3,5", "每周一、周三、周五 08:00", "every Monday, Wednesday, Friday at 08:00"],
  [
    "0 8 * * 1-7",
    "每周一、周二、周三、周四、周五、周六、周日 08:00",
    "every Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday at 08:00",
  ],
  ["*/5 * * * *", "每 5 分钟", "every 5 minutes"],
  ["0 */6 * * *", "每 6 小时", "every 6 hours"],
  ["0 */6 * * 2", "每 6 小时（周二）", "every 6 hours (Tuesday)"],
  ["0 0 9 1 1 * 2027", "一次性 · 2027年1月1日 09:00", "once · 2027-01-01 09:00"],
];

const unreadable = [
  "0 9 1 * *",
  "0 9 * * 8",
  "5 0 9 1 1 * 2027",
  "0 0 9 1 1 1 2027",
  "not a cron",
  "",
  "0 9 * *",
  "0 9 * * * *",
];

describe("describeCron", () => {
  it.each(readable)("%s 给出可读描述", (cron, zh, en) => {
    expect(describeCron(cron, "zh")).toEqual({ readable: true, text: zh });
    expect(describeCron(cron, "en")).toEqual({ readable: true, text: en });
  });

  it("默认用中文", () => {
    expect(describeCron("0 9 * * *")).toEqual({ readable: true, text: "每天 09:00" });
  });

  it.each(unreadable)("%s 给出无法解析而不是抛错", (cron) => {
    expect(describeCron(cron, "zh")).toEqual({ readable: false, text: cron });
    expect(describeCron(cron, "en")).toEqual({ readable: false, text: cron });
  });

  it("忽略 cron 两端与多余的空白", () => {
    expect(describeCron("  0   9 * * *  ", "zh")).toEqual({ readable: true, text: "每天 09:00" });
  });
});

describe("isOnceCron", () => {
  it("年份固定的七段 cron 是一次性", () => {
    expect(isOnceCron("0 0 9 1 1 * 2027")).toBe(true);
  });

  it.each(["0 9 * * *", "0 9 * * 1", "5 0 9 1 1 * 2027", "0 0 9 1 1 1 2027", "0 0 9 1 1 * 27", "not a cron"])(
    "%s 不是一次性",
    (cron) => {
      expect(isOnceCron(cron)).toBe(false);
    },
  );
});

describe("isOnceTaskDone", () => {
  it("一次性任务已经跑完且没有下一次运行", () => {
    expect(isOnceTaskDone({ cron: "0 0 9 1 1 * 2027", nextRunAt: null, lastRunAt: 1_700_000_000_000 })).toBe(true);
  });

  it("还有下一次运行就没有跑完", () => {
    expect(isOnceTaskDone({ cron: "0 0 9 1 1 * 2027", nextRunAt: 1_700_000_000_000, lastRunAt: null })).toBe(false);
  });

  it("从未跑过的任务不算跑完", () => {
    expect(isOnceTaskDone({ cron: "0 0 9 1 1 * 2027", nextRunAt: null, lastRunAt: null })).toBe(false);
  });

  it("重复任务永远不算跑完", () => {
    expect(isOnceTaskDone({ cron: "0 9 * * *", nextRunAt: null, lastRunAt: 1_700_000_000_000 })).toBe(false);
  });
});

describe("cronNextRuns", () => {
  const from = new Date(Date.UTC(2027, 0, 1, 0, 0, 0));

  it("给出接下来的运行时间", () => {
    expect(cronNextRuns("0 9 * * *", 2, "UTC", from)).toEqual([
      Date.UTC(2027, 0, 1, 9, 0, 0),
      Date.UTC(2027, 0, 2, 9, 0, 0),
    ]);
  });

  it("按时区计算", () => {
    expect(cronNextRuns("0 9 * * *", 1, "Asia/Tokyo", new Date(Date.UTC(2026, 11, 31, 12)))).toEqual([
      Date.UTC(2027, 0, 1, 0, 0, 0),
    ]);
  });

  it("不传时区时按本地时区计算", () => {
    const [ts] = cronNextRuns("0 9 * * *", 1, undefined, from);
    const local = new Date(ts);
    expect([local.getHours(), local.getMinutes()]).toEqual([9, 0]);
  });

  it("一次性 cron 只给一个时刻", () => {
    expect(cronNextRuns("0 0 9 1 1 * 2027", 3, "UTC", from)).toEqual([Date.UTC(2027, 0, 1, 9, 0, 0)]);
  });

  it("一次性时刻已过就没有下文", () => {
    expect(cronNextRuns("0 0 9 1 1 * 2027", 3, "UTC", from)).toHaveLength(1);
    expect(cronNextRuns("0 0 9 1 1 * 2026", 3, "UTC", from)).toEqual([]);
  });

  it.each(["not a cron", "", "0 9 * * 8", "0 0 9 1 1 * 2027 extra"])("无法解析的 %s 不抛错，返回空", (cron) => {
    expect(cronNextRuns(cron, 3, "UTC", from)).toEqual([]);
  });

  it("数量为 0 时不返回任何时刻", () => {
    expect(cronNextRuns("0 9 * * *", 0, "UTC", from)).toEqual([]);
  });
});
