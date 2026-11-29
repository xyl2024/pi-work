import type { McpServerConfig, McpServerInput } from "@/lib/shared/mcp";

async function requestJson<T>(res: Promise<Response>): Promise<T> {
  const response = await res;
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : `HTTP ${response.status}`);
  }
  return body as T;
}

export function fetchMcpServers(): Promise<{ servers: McpServerConfig[] }> {
  return requestJson(fetch("/api/mcp/servers"));
}

export function createMcpServer(input: McpServerInput): Promise<{ server: McpServerConfig }> {
  return requestJson(
    fetch("/api/mcp/servers", { method: "POST", body: JSON.stringify(input) }),
  );
}

export function updateMcpServer(
  id: string,
  input: McpServerInput,
): Promise<{ server: McpServerConfig }> {
  return requestJson(
    fetch(`/api/mcp/servers/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  );
}

export function deleteMcpServer(id: string): Promise<void> {
  return requestJson(fetch(`/api/mcp/servers/${id}`, { method: "DELETE" })).then(() => undefined);
}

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

export function fetchMcpConnections(): Promise<{ connections: McpConnectionState[] }> {
  return requestJson(fetch("/api/mcp/connections"));
}

export function connectMcpServer(id: string): Promise<{ connected: boolean }> {
  return requestJson(fetch(`/api/mcp/servers/${id}/connect`, { method: "POST" }));
}

export function disconnectMcpServerById(id: string): Promise<{ connected: boolean }> {
  return requestJson(fetch(`/api/mcp/servers/${id}/disconnect`, { method: "POST" }));
}

export function fetchMcpTools(id: string): Promise<{ tools: McpToolInfo[] }> {
  return requestJson(fetch(`/api/mcp/servers/${id}/tools`));
}

export function callMcpToolById(
  id: string,
  name: string,
  args: unknown,
): Promise<{ result: unknown }> {
  return requestJson(
    fetch(`/api/mcp/servers/${id}/tools/call`, {
      method: "POST",
      body: JSON.stringify({ name, args }),
    }),
  );
}
