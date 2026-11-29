import { NextResponse } from "next/server";
import { connectionStates } from "@/lib/server/mcp-connections";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ connections: connectionStates() });
}
