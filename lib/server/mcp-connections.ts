import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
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
  inputSchema: unknown;
}

interface McpConnection {
  client: Client;
  tools: McpToolInfo[];
  idleTimer: NodeJS.Timeout | null;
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

const DEFAULT_IDLE_TIMEOUT_MS = 5 * 60_000;

function idleTimeoutMs(): number {
  const raw = Number(process.env.PI_WORK_MCP_IDLE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_IDLE_TIMEOUT_MS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function scheduleIdleReap(id: string): void {
  const connection = store().connections.get(id);
  if (connection === undefined || connection.idleTimer !== null) return;
  connection.idleTimer = setTimeout(() => {
    void disconnectMcpServer(id);
  }, idleTimeoutMs());
}

function touchConnection(id: string): void {
  const connection = store().connections.get(id);
  if (connection === undefined || connection.idleTimer === null) return;
  clearTimeout(connection.idleTimer);
  connection.idleTimer = null;
  scheduleIdleReap(id);
}

function stdioTransport(config: Extract<McpServerConfig, { type: "local" }>): StdioClientTransport {
  return new StdioClientTransport({
    command: config.command,
    args: config.args,
    env: { ...getDefaultEnvironment(), ...config.env },
    cwd: config.cwd ?? undefined,
  });
}

export async function connectMcpServer(config: McpServerConfig): Promise<void> {
  await disconnectMcpServer(config.id);
  const client = new Client({ name: "pi-work", version: "1.0.0" });
  try {
    const transport =
      config.type === "remote"
        ? new StreamableHTTPClientTransport(new URL(config.url), {
            requestInit: { headers: authHeaders(config) },
          })
        : stdioTransport(config);
    await client.connect(transport);
    const { tools } = await client.listTools();
    store().connections.set(config.id, {
      client,
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? null,
        inputSchema: tool.inputSchema,
      })),
      idleTimer: null,
    });
    store().states.set(config.id, { id: config.id, connected: true, error: null });
    if (config.type === "local") scheduleIdleReap(config.id);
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
  if (connection === undefined) return;
  if (connection.idleTimer !== null) clearTimeout(connection.idleTimer);
  await closeClient(connection.client);
}

async function closeClient(client: Client): Promise<void> {
  try {
    await client.close();
  } catch {
    return;
  }
}

export class McpConnectError extends Error {}

export class McpToolCallError extends Error {}

export async function callMcpTool(id: string, name: string, args: unknown): Promise<unknown> {
  touchConnection(id);
  const connection = store().connections.get(id);
  if (connection === undefined) throw new McpToolCallError("server is not connected");
  try {
    const result = await connection.client.callTool({
      name,
      arguments: isRecord(args) ? args : {},
    });
    if (result.isError === true) {
      const text = Array.isArray(result.content)
        ? result.content
            .filter((block): block is { type: "text"; text: string } => block.type === "text")
            .map((block) => block.text)
            .join("\n")
        : "";
      throw new McpToolCallError(text || "tool returned an error");
    }
    return result;
  } catch (error) {
    if (error instanceof McpToolCallError) throw error;
    throw new McpToolCallError(error instanceof Error ? error.message : String(error));
  }
}

export function mcpTools(id: string): McpToolInfo[] | null {
  touchConnection(id);
  return store().connections.get(id)?.tools ?? null;
}
