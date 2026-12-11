import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

const PUSHED_PATHS = [
  "components/app-shell/AppShell.tsx",
  "components/chat/BackgroundJobsButton.tsx",
  "components/chat/SubagentSessionsButton.tsx",
  "components/panels/channels/ChannelDetailPage.tsx",
  "components/panels/scheduler/SchedulerDetailPage.tsx",
  "hooks/runningSessionsStore.ts",
  "hooks/useH5GitStatus.ts",
  "hooks/useH5StatusBar.ts",
  "lib/client/git-status-store.ts",
  "lib/client/h5-status-stream.ts",
  "lib/client/scheduler-panel.ts",
  "lib/client/scheduler-unread.ts",
  "lib/client/status-stream.ts",
];

const TIMER_FREE = PUSHED_PATHS.filter(
  (file) => file !== "lib/client/git-status-store.ts" && file !== "lib/client/status-stream.ts",
);

const VISIBILITY_OWNERS = new Set([
  "lib/client/status-stream.ts",
  "components/sessions/SessionSidebar.tsx",
  "components/app-shell/AppShell.tsx",
]);

const RETIRED = [
  "app/api/sessions/running/route.ts",
  "app/api/channels/[channelId]/activity/route.ts",
  "lib/shared/scheduler-cadence.ts",
];

function read(file: string): string {
  return readFileSync(join(root, file), "utf8");
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, dir))) {
    const path = join(dir, entry);
    if (statSync(join(root, path)).isDirectory()) {
      found.push(...sourceFiles(path));
      continue;
    }
    if ([".ts", ".tsx"].includes(extname(entry))) found.push(path);
  }
  return found;
}

describe("migrated status paths carry no interval timers", () => {
  it.each(PUSHED_PATHS)("%s", (file) => {
    expect(read(file)).not.toContain("setInterval");
  });
});

describe("migrated status paths re-read on a pushed frame", () => {
  it.each(TIMER_FREE)("%s carries no timer of its own", (file) => {
    const source = read(file);
    expect(source).not.toContain("setInterval");
    expect(source).not.toContain("setTimeout");
  });
});

describe("page visibility has one owner", () => {
  it("confines document.hidden and visibilitychange to the files that own them", () => {
    const offenders = ["lib", "hooks", "components", "app"]
      .flatMap(sourceFiles)
      .filter((file) => !VISIBILITY_OWNERS.has(file))
      .filter((file) => {
        const source = read(file);
        return source.includes("document.hidden") || source.includes("visibilitychange");
      });

    expect(offenders).toEqual([]);
  });
});

describe("polling-only endpoints", () => {
  it.each(RETIRED)("%s is gone once nothing else consumes its data", (file) => {
    expect(existsSync(join(root, file))).toBe(false);
  });
});

describe("the status bar snapshot", () => {
  it("does not spawn git, and is not the source of pushed state", () => {
    const source = read("app/api/status-bar/route.ts");
    expect(source).not.toContain("readGitSummary");
    expect(source).not.toContain('summarize("today"');
    expect(source).not.toContain("listChannels");
  });
});

describe("no polling cadence module is left behind", () => {
  it("keeps the scheduler cadence out of the source tree", () => {
    const matches = [...sourceFiles("lib"), ...sourceFiles("hooks"), ...sourceFiles("components")].filter((file) =>
      read(file).includes("scheduler-cadence"),
    );
    expect(matches).toEqual([]);
  });
});
