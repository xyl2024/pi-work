import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/skills/detail/route";

const created: string[] = [];

function skillDir(frontmatter: string[]): { dir: string; filePath: string } {
  const root = mkdtempSync(join(tmpdir(), "pi-work-skill-"));
  created.push(root);
  const dir = join(root, "demo");
  mkdirSync(dir);
  const filePath = join(dir, "SKILL.md");
  writeFileSync(filePath, [...frontmatter, "", "# Demo", ""].join("\n"));
  return { dir, filePath };
}

function request(filePath: string): Promise<Response> {
  const url = `http://localhost/api/skills/detail?filePath=${encodeURIComponent(filePath)}`;
  return GET(new NextRequest(url));
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

describe("GET /api/skills/detail", () => {
  it("returns the name and description declared in the frontmatter", async () => {
    const { filePath } = skillDir([
      "---",
      "name: demo",
      `description: '演示技能：拿来就能用'`,
      "disable-model-invocation: true",
      "---",
    ]);

    const res = await request(filePath);

    expect(res.status).toBe(200);
    expect((await res.json()).meta).toEqual({
      name: "demo",
      description: "演示技能：拿来就能用",
    });
  });
});
