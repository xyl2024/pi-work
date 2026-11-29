import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { McpServerConfig } from "@/lib/shared/mcp";

export interface McpConnectionState {
  id: string;
  connected: boolean;
  error: string | null;
}

export interface McpToolInfo {
  name: string;
  description: string | null;
}

interface McpConnection {
  client: Client;
  tools: McpToolInfo[];
}

interface McpConnectionStore {
  connections: Map<string, McpConnection>;
  states: Map<string, McpConnectionState>;
}

const STORE_KEY = Symbol.for("pi-work.mcp-connections");

function store(): McpConnectionStore {
  const holder = globalThis as typeof globalThis & { [STORE_KEY]?: McpConnectionStore };
  holder[STORE_KEY] ??= { connections: new Map(), states: new Map() };
  return holder[STORE_KEY];
}

export function connectionStates(): McpConnectionState[] {
  return [...store().states.values()];
}


function authHeaders(config: McpServerConfig): Record<string, string> {
  if (config.type !== "remote") return {};
  const headers = { ...config.headers };
  if (config.bearerToken !== null) {
    headers.Authorization = `Bearer ${config.bearerToken}`;
  }
  return headers;
}

export async function connectMcpServer(config: McpServerConfig): Promise<void> {
  if (config.type !== "remote") {
    throw new McpConnectError("local server connection is not supported yet");
  }
  await disconnectMcpServer(config.id);
  const client = new Client({ name: "pi-work", version: "1.0.0" });
  try {
    const transport = new StreamableHTTPClientTransport(new URL(config.url), {
      requestInit: { headers: authHeaders(config) },
    });
    await client.connect(transport);
    const { tools } = await client.listTools();
    store().connections.set(config.id, {
      client,
      tools: tools.map((tool) => ({ name: tool.name, description: tool.description ?? null })),
    });
    store().states.set(config.id, { id: config.id, connected: true, error: null });
  } catch (error) {
    void closeClient(client);
    const message = error instanceof Error ? error.message : String(error);
    store().states.set(config.id, { id: config.id, connected: false, error: message });
    throw new McpConnectError(message);
  }
}

export async function disconnectMcpServer(id: string): Promise<void> {
  const connection = store().connections.get(id);
  store().connections.delete(id);
  store().states.set(id, { id, connected: false, error: null });
  if (connection !== undefined) await closeClient(connection.client);
}

async function closeClient(client: Client): Promise<void> {
  try {
    await client.close();
  } catch {
    return;
  }
}

export class McpConnectError extends Error {}

export function mcpTools(id: string): McpToolInfo[] | null {
  return store().connections.get(id)?.tools ?? null;
}
