import { statSync } from "fs";
import { basename, dirname } from "path";
import { NextRequest, NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { buildDirectoryZip, contentDisposition } from "@/lib/server/files/handler";
import { loadCwdSkills } from "@/lib/server/skills-loader";

export const dynamic = "force-dynamic";

const log = createLogger("api/skills/export");

function zipFileName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, "-").trim();
  return `${cleaned || fallback}.zip`;
}

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const cwd = req.nextUrl.searchParams.get("cwd");
  const filePath = req.nextUrl.searchParams.get("filePath");
  if (!cwd || !filePath) {
    return NextResponse.json({ error: "cwd and filePath are required" }, { status: 400 });
  }

  try {
    const { skills } = await loadCwdSkills(cwd);
    const skill = skills.find((candidate) => candidate.filePath === filePath);
    if (!skill) {
      return NextResponse.json({ error: "skill is not loaded for this cwd" }, { status: 404 });
    }

    const skillDir = dirname(filePath);
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(skillDir);
    } catch {
      return NextResponse.json({ error: "skill directory not found" }, { status: 404 });
    }
    if (!stat.isDirectory()) {
      return NextResponse.json({ error: "skill directory not found" }, { status: 404 });
    }

    const zip = await buildDirectoryZip(skillDir);
    const fileName = zipFileName(skill.name, basename(skillDir));
    log.info("skill exported", {
      cwd,
      filePath,
      bytes: zip.byteLength,
      durationMs: elapsedMs(startedAt),
    });
    return new Response(zip, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": contentDisposition(fileName),
        "Content-Length": String(zip.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "TOO_LARGE") {
      return NextResponse.json({ error: "Skill directory too large to export" }, { status: 413 });
    }
    log.error("skill export failed", { cwd, filePath, error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
