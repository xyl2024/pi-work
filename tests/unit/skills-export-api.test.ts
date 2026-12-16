import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { NextRequest } from "next/server";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/skills/export/route";

const created: string[] = [];
let previousDataDir: string | undefined;

function skillWorkspace(): { cwd: string; filePath: string; root: string; outside: string } {
  const root = mkdtempSync(join(tmpdir(), "pi-work-skill-export-"));
  created.push(root);
  const cwd = join(root, "workspace");
  const dir = join(cwd, ".pi", "skills", "demo");
  mkdirSync(join(dir, "references"), { recursive: true });
  mkdirSync(join(dir, "scripts"), { recursive: true });
  const filePath = join(dir, "SKILL.md");
  writeFileSync(filePath, ["---", "name: demo", "description: Demo skill", "---", "", "# Demo", ""].join("\n"));
  writeFileSync(join(dir, "references", "guide.md"), "# Guide\n");
  writeFileSync(join(dir, "scripts", "run.sh"), "echo ok\n");
  const outside = join(root, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "secret.txt"), "top secret\n");
  symlinkSync(outside, join(dir, "escape"));
  return { cwd, filePath, root, outside };
}

function request(cwd: string, filePath: string): Promise<Response> {
  const query = `?cwd=${encodeURIComponent(cwd)}&filePath=${encodeURIComponent(filePath)}`;
  return GET(new NextRequest(`http://localhost/api/skills/export${query}`));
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

describe("GET /api/skills/export", () => {
  it("zips the whole skill directory as an attachment", async () => {
    const { cwd, filePath } = skillWorkspace();

    const res = await request(cwd, filePath);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toContain("demo.zip");
    const zip = await JSZip.loadAsync(await res.arrayBuffer());
    expect(await zip.file("SKILL.md")?.async("string")).toContain("# Demo");
    expect(await zip.file("references/guide.md")?.async("string")).toBe("# Guide\n");
    expect(await zip.file("scripts/run.sh")?.async("string")).toBe("echo ok\n");
    expect(Object.keys(zip.files).some((name) => name.includes("secret"))).toBe(false);
  });

  it("rejects a skill that is not loaded for the cwd", async () => {
    const { cwd, outside } = skillWorkspace();
    const filePath = join(outside, "SKILL.md");
    writeFileSync(filePath, ["---", "name: outside", "---", "", "# Outside", ""].join("\n"));

    const res = await request(cwd, filePath);

    expect(res.status).toBe(404);
  });

  it("requires both cwd and filePath", async () => {
    const res = await GET(new NextRequest("http://localhost/api/skills/export"));

    expect(res.status).toBe(400);
  });
});
