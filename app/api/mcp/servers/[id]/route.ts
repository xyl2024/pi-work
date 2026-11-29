import { NextResponse } from "next/server";
import { validateMcpServerInput, type McpServerConfig } from "@/lib/shared/mcp";
import { readMcpServers, writeMcpServers } from "@/lib/server/mcp-store";
import { disconnectMcpServer } from "@/lib/server/mcp-connections";

export const dynamic = "force-dynamic";

function replaceServer(servers: McpServerConfig[], id: string, next: McpServerConfig | null): McpServerConfig[] {
  let found = false;
  const updated = servers.flatMap((server) => {
    if (server.id !== id) return [server];
    found = true;
    return next === null ? [] : [next];
  });
  if (!found) return servers;
  return updated;
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => undefined);
  const validated = validateMcpServerInput(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  try {
    const servers = readMcpServers();
    const existing = servers.find((server) => server.id === id);
    if (!existing) {
      return NextResponse.json({ error: "server not found" }, { status: 404 });
    }
    const next: McpServerConfig = { id, ...validated.value };
    writeMcpServers(replaceServer(servers, id, next));
    await disconnectMcpServer(id);
    return NextResponse.json({ server: next });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const servers = readMcpServers();
    if (!servers.some((server) => server.id === id)) {
      return NextResponse.json({ error: "server not found" }, { status: 404 });
    }
    writeMcpServers(replaceServer(servers, id, null));
    await disconnectMcpServer(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
