import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

const NON_SCHEDULER_CALLERS = [
  "lib/client/memory-panel.ts",
  "components/panels/memory/MemoryDetailPage.tsx",
  "components/panels/channels/ChannelsListPage.tsx",
  "lib/client/open-management-panel-store.ts",
];

describe("leave intent wording", () => {
  it("keeps the scheduler's own words out of every other main view", () => {
    for (const file of NON_SCHEDULER_CALLERS) {
      const source = readFileSync(path.join(repoRoot, file), "utf8");
      expect(source, file).not.toMatch(/"(select_task|new_task)"/);
    }
  });

  it("lets the scheduler keep them", () => {
    const source = readFileSync(path.join(repoRoot, "lib/client/scheduler-panel.ts"), "utf8");
    expect(source).toMatch(/"(select_task|new_task)"/);
  });
});
