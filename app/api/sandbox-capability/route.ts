import { NextResponse } from "next/server";
import { resolveSandboxCapability } from "@/lib/server/sandbox/capability";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ capability: await resolveSandboxCapability() });
}
