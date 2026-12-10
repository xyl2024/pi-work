import { NextResponse } from "next/server";
import { readWorkspaceCatalog } from "@/lib/server/execution-catalog";

export const dynamic = "force-dynamic";

export async function GET() {
  const catalog = await readWorkspaceCatalog();
  return NextResponse.json({ roots: catalog.roots.map((root) => root.path) });
}
