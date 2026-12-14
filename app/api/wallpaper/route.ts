import { NextResponse } from "next/server";
import { mkdirSync, statSync, readFileSync, writeFileSync, rmSync } from "fs";
import { randomUUID } from "crypto";
import { readConfig, writeConfig } from "@/lib/server/config";
import { dataPath } from "@/lib/server/data-dir";
import {
  WALLPAPER_DIR,
  WALLPAPER_MAX_IMAGES,
  WALLPAPER_UPLOAD_ACCEPTED_TYPES,
  WALLPAPER_UPLOAD_MAX_BYTES,
  isWallpaperId,
} from "@/lib/shared/config-types";
import { createLogger, elapsedMs } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

const log = createLogger("api/wallpaper");

function wallpaperDir(): string {
  return dataPath(WALLPAPER_DIR);
}

function wallpaperFile(id: string): string {
  return dataPath(WALLPAPER_DIR, id);
}

function idFromUrl(req: Request): string | null {
  const id = new URL(req.url).searchParams.get("id");
  return isWallpaperId(id) ? id : null;
}

export async function GET(req: Request) {
  const id = idFromUrl(req);
  if (!id) return NextResponse.json({ error: "wallpaper id required" }, { status: 400 });
  try {
    const stat = statSync(wallpaperFile(id));
    const etag = `"${id}-${stat.size}-${Math.round(stat.mtimeMs)}"`;
    if (req.headers.get("if-none-match") === etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: etag } });
    }
    const bytes = readFileSync(wallpaperFile(id));
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "no-cache",
        ETag: etag,
      },
    });
  } catch {
    return NextResponse.json({ error: "wallpaper not found" }, { status: 404 });
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const config = readConfig();
    if (config.wallpaper.images.length >= WALLPAPER_MAX_IMAGES) {
      return NextResponse.json({ error: `at most ${WALLPAPER_MAX_IMAGES} wallpapers can be stored` }, { status: 400 });
    }
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "wallpaper upload requires a file field" }, { status: 400 });
    }
    if (!(WALLPAPER_UPLOAD_ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
      return NextResponse.json(
        { error: `wallpaper file type must be one of ${WALLPAPER_UPLOAD_ACCEPTED_TYPES.join(", ")}` },
        { status: 400 },
      );
    }
    if (file.size > WALLPAPER_UPLOAD_MAX_BYTES) {
      return NextResponse.json({ error: "wallpaper file is too large" }, { status: 400 });
    }
    const id = `${randomUUID()}.webp`;
    mkdirSync(wallpaperDir(), { recursive: true });
    writeFileSync(wallpaperFile(id), Buffer.from(await file.arrayBuffer()));
    writeConfig({
      ...config,
      wallpaper: { ...config.wallpaper, images: [...config.wallpaper.images, id], active: id },
    });
    log.info("wallpaper uploaded", { id, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ success: true, id });
  } catch (error) {
    log.error("wallpaper upload failed", { error: String(error), durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const startedAt = Date.now();
  const id = idFromUrl(req);
  if (!id) return NextResponse.json({ error: "wallpaper id required" }, { status: 400 });
  try {
    const config = readConfig();
    const images = config.wallpaper.images.filter((image) => image !== id);
    try {
      rmSync(wallpaperFile(id), { force: true });
    } catch {
      log.warn("wallpaper file removal failed", { id, durationMs: elapsedMs(startedAt) });
    }
    const active =
      config.wallpaper.active === id ? (images[0] ?? null) : (config.wallpaper.active ?? images[0] ?? null);
    writeConfig({ ...config, wallpaper: { ...config.wallpaper, images, active } });
    log.info("wallpaper deleted", { id, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ success: true, active });
  } catch (error) {
    log.error("wallpaper delete failed", { error: String(error), durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
