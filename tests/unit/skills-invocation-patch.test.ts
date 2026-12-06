import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PATCH } from "@/app/api/skills/route";
import { readConfig } from "@/lib/server/config";

const created: string[] = [];
let previousDataDir: string | undefined;

function skillWorkspace(frontmatter: string[]): { cwd: string; filePath: string } {
  const cwd = mkdtempSync(join(tmpdir(), "pi-work-cwd-"));
  created.push(cwd);
  const dir = join(cwd, ".pi", "skills", "demo");
  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, "SKILL.md");
  writeFileSync(filePath, [...frontmatter, "", "# Demo", ""].join("\n"));
  return { cwd, filePath };
}

function patch(body: { cwd: string; filePath: string; disableModelInvocation: boolean }) {
  return PATCH(
    new Request("http://localhost/api/skills", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  previousDataDir = process.env.PI_WORK_DATA_DIR;
  const dataDir = mkdtempSync(join(tmpdir(), "pi-work-data-"));
  created.push(dataDir);
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (previousDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = previousDataDir;
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

describe("PATCH /api/skills", () => {
  it("writes disable-model-invocation back into the SKILL.md frontmatter", async () => {
    const { cwd, filePath } = skillWorkspace([
      "---",
      "name: demo",
      "description: Demo skill",
      "disable-model-invocation: true",
      "---",
    ]);

    expect((await patch({ cwd, filePath, disableModelInvocation: false })).status).toBe(200);
    expect(readFileSync(filePath, "utf-8")).not.toContain("disable-model-invocation");

    expect((await patch({ cwd, filePath, disableModelInvocation: true })).status).toBe(200);
    expect(readFileSync(filePath, "utf-8")).toContain("disable-model-invocation: true");
  });

  it("drops the config override so the frontmatter is the only source", async () => {
    const { cwd, filePath } = skillWorkspace([
      "---",
      "name: demo",
      "description: Demo skill",
      "---",
    ]);
    writeFileSync(
      join(process.env.PI_WORK_DATA_DIR!, "config.yaml"),
      `disabled_skills:\n  ${JSON.stringify(cwd)}:\n    - ${JSON.stringify(filePath)}\n`,
    );
    expect(readConfig().disabled_skills[cwd]).toEqual([filePath]);

    expect((await patch({ cwd, filePath, disableModelInvocation: false })).status).toBe(200);

    expect(readConfig().disabled_skills[cwd]).toBeUndefined();
  });
});
