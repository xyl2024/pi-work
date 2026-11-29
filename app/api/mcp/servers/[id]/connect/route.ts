import { NextResponse } from "next/server";
import { readMcpServers } from "@/lib/server/mcp-store";
import { connectMcpServer, McpConnectError } from "@/lib/server/mcp-connections";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const server = readMcpServers().find((entry) => entry.id === id);
  if (!server) {
    return NextResponse.json({ error: "server not found" }, { status: 404 });
  }
  try {
    await connectMcpServer(server);
    return NextResponse.json({ connected: true, error: null });
  } catch (error) {
    const message = error instanceof McpConnectError ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
