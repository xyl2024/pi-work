"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import {
  connectMcpServer,
  createMcpServer,
  deleteMcpServer,
  disconnectMcpServerById,
  fetchMcpConnections,
  fetchMcpServers,
  fetchMcpTools,
  callMcpToolById,
  updateMcpServer,
  type McpConnectionState,
  type McpToolInfo,
} from "./mcp-io";
import { errorMessage } from "@/lib/shared/error-message";
import {
  type McpServerConfig,
  type McpServerFormValues,
  mcpInputFromForm,
} from "@/lib/shared/mcp";

export type McpFormValues = McpServerFormValues;
export interface McpViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  servers: McpServerConfig[];
  query: string;
  selectedId: string | null;
  creating: boolean;
  editingId: string | null;
  importing: boolean;
  form: McpFormValues | null;
  formBaseline: McpFormValues | null;
  saving: boolean;
  saveError: string | null;
  importText: string;
  importError: string | null;
  importRunning: boolean;
  connections: Record<string, McpConnectionState>;
  connectingIds: string[];
  tools: Record<string, McpToolInfo[]>;
  activeTool: Record<string, string | null>;
  toolRuns: Record<string, McpToolRun>;
}

export interface McpToolRun {
  running: boolean;
  result: string | null;
  error: string | null;
}

const INITIAL: McpViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  servers: [],
  query: "",
  selectedId: null,
  creating: false,
  editingId: null,
  importing: false,
  form: null,
  formBaseline: null,
  saving: false,
  saveError: null,
  importText: "",
  importError: null,
  importRunning: false,
  connections: {},
  connectingIds: [],
  tools: {},
  activeTool: {},
  toolRuns: {},
};

const ROOT_PAGE = { kind: "browse" } as const;

export function setMcpQuery(query: string): void {
  mcpPanel.patch({ query });
}

export function startMcpCreate(): void {
  const form: McpFormValues = {
    serverType: "remote",
    name: "",
    url: "",
    bearerToken: "",
    headersText: "",
    command: "",
    argsText: "",
    envText: "",
    cwd: "",
  };
  mcpPanel.patch({ creating: true, selectedId: null, form, formBaseline: form, saveError: null });
}

export function startMcpEdit(id: string): void {
  const server = mcpPanel.get().servers.find((entry) => entry.id === id);
  if (!server) return;
  const form = mcpFormFromServer(server);
  mcpPanel.patch({ editingId: id, selectedId: id, form, formBaseline: form, saveError: null });
}

export function discardMcpForm(): void {
  mcpPanel.patch({
    creating: false,
    editingId: null,
    selectedId: null,
    form: null,
    formBaseline: null,
    saveError: null,
  });
}

export function updateMcpForm(partial: Partial<McpFormValues>): void {
  const { form } = mcpPanel.get();
  if (form === null) return;
  mcpPanel.patch({ form: { ...form, ...partial } });
}

function mcpFormFromServer(server: McpServerConfig): McpFormValues {
  if (server.type === "local") {
    return {
      serverType: "local",
      name: server.name,
      url: "",
      bearerToken: "",
      headersText: "",
      command: server.command,
      argsText: server.args.join("\n"),
      envText: Object.entries(server.env)
        .map(([key, value]) => `${key}=${value}`)
        .join("\n"),
      cwd: server.cwd ?? "",
    };
  }
  return {
    serverType: "remote",
    name: server.name,
    url: server.url,
    bearerToken: server.bearerToken ?? "",
    headersText: Object.entries(server.headers)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n"),
    command: "",
    argsText: "",
    envText: "",
    cwd: "",
  };
}

export async function saveMcpForm(): Promise<void> {
  const state = mcpPanel.get();
  const form = state.form;
  if (form === null || state.saving) return;
  mcpPanel.patch({ saving: true, saveError: null });
  try {
    const parsed = mcpInputFromForm(form);
    if (!parsed.ok) {
      mcpPanel.patch({ saving: false, saveError: parsed.error });
      return;
    }
    const input = parsed.value;
    const { server } =
      state.editingId !== null
        ? await updateMcpServer(state.editingId, input)
        : await createMcpServer(input);
    const servers = await fetchMcpServers().then((r) => r.servers);
    const savedForm = mcpFormFromServer(server);
    const current = mcpPanel.get();
    const tools = { ...current.tools };
    const connections = { ...current.connections };
    if (state.editingId !== null) {
      delete tools[server.id];
      connections[server.id] = { id: server.id, connected: false, error: null, toolCount: null };
    }
    mcpPanel.patch({
      saving: false,
      servers,
      creating: false,
      editingId: server.id,
      selectedId: server.id,
      form: savedForm,
      formBaseline: savedForm,
      loaded: true,
      loadError: null,
      tools,
      connections,
    });
  } catch (e) {
    mcpPanel.patch({ saving: false, saveError: errorMessage(e) });
  }
}

export async function deleteMcpServerEntry(id: string): Promise<void> {
  await deleteMcpServer(id);
  const servers = await fetchMcpServers().then((r) => r.servers);
  const state = mcpPanel.get();
  mcpPanel.patch({
    servers,
    selectedId: state.selectedId === id ? null : state.selectedId,
    editingId: state.editingId === id ? null : state.editingId,
  });
}

export function startMcpImport(): void {
  mcpPanel.patch({ importing: true, importError: null });
}

export function discardMcpImport(): void {
  mcpPanel.patch({ importing: false, importText: "", importError: null });
}

export function setMcpImportText(importText: string): void {
  mcpPanel.patch({ importText });
}

export async function runMcpImport(): Promise<void> {
  const { importMcpServersJson } = await import("@/lib/shared/mcp-import");
  const state = mcpPanel.get();
  if (state.importRunning) return;
  const result = importMcpServersJson(state.importText);
  if (!result.ok) {
    mcpPanel.patch({ importError: result.error });
    return;
  }
  mcpPanel.patch({ importRunning: true, importError: null });
  try {
    for (const input of result.servers) {
      await createMcpServer(input);
    }
    const servers = await fetchMcpServers().then((r) => r.servers);
    mcpPanel.patch({
      importRunning: false,
      importing: false,
      importText: "",
      servers,
      loaded: true,
      loadError: null,
    });
  } catch (e) {
    mcpPanel.patch({ importRunning: false, importError: errorMessage(e) });
  }
}

const mcpAdapter: PanelViewAdapter<McpViewState, typeof ROOT_PAGE, void, string> = {
  kind: "mcp",
  initial: INITIAL,
  rootPage: ROOT_PAGE,
  loadPolicy: "on-open",
  key: () => "mcp",
  release() {},
  async load(_key, { patch, signal }) {
    patch({ loading: true, loadError: null });
    try {
      const { servers } = await fetchMcpServers();
      if (signal.aborted) return;
      patch({ loading: false, loaded: true, servers });
    } catch (e) {
      if (signal.aborted) return;
      patch({ loading: false, loaded: false, loadError: errorMessage(e) });
    }
  },
};

export const mcpPanel: PanelViewStore<McpViewState, typeof ROOT_PAGE, void> =
  createPanelViewStore(mcpAdapter);

export function useMcpPanel() {
  return mcpPanel.useSnapshot();
}

export function reloadMcpServers(): void {
  mcpPanel.reload();
}

export async function refreshMcpConnections(): Promise<void> {
  const { connections } = await fetchMcpConnections();
  const map = Object.fromEntries(connections.map((entry) => [entry.id, entry]));
  const state = mcpPanel.get();
  const tools = Object.fromEntries(
    Object.entries(state.tools).filter(([id]) => map[id]?.connected),
  );
  const activeTool = Object.fromEntries(
    Object.entries(state.activeTool).filter(([id]) => map[id]?.connected),
  );
  mcpPanel.patch({ connections: map, tools, activeTool });
}

export async function connectServer(id: string): Promise<void> {
  const state = mcpPanel.get();
  if (state.connectingIds.includes(id)) return;
  mcpPanel.patch({
    connectingIds: [...state.connectingIds, id],
    connections: { ...state.connections, [id]: { id, connected: false, error: null, toolCount: null } },
  });
  try {
    await connectMcpServer(id);
    const { tools } = await fetchMcpTools(id);
    const current = mcpPanel.get();
    mcpPanel.patch({
      connectingIds: current.connectingIds.filter((entry) => entry !== id),
      connections: {
        ...current.connections,
        [id]: { id, connected: true, error: null, toolCount: tools.length },
      },
      tools: { ...current.tools, [id]: tools },
    });
  } catch (e) {
    const current = mcpPanel.get();
    mcpPanel.patch({
      connectingIds: current.connectingIds.filter((entry) => entry !== id),
      connections: {
        ...current.connections,
        [id]: { id, connected: false, error: errorMessage(e), toolCount: null },
      },
    });
  }
}

export function toggleMcpTool(serverId: string, toolName: string): void {
  const current = mcpPanel.get();
  const next = current.activeTool[serverId] === toolName ? null : toolName;
  mcpPanel.patch({ activeTool: { ...current.activeTool, [serverId]: next } });
}

export function toolRunKey(serverId: string, toolName: string): string {
  return `${serverId}:${toolName}`;
}

export async function runMcpTool(
  serverId: string,
  toolName: string,
  argsText: string,
): Promise<void> {
  const key = toolRunKey(serverId, toolName);
  const current = mcpPanel.get();
  if (current.toolRuns[key]?.running) return;
  let parsed: unknown;
  try {
    parsed = argsText.trim() === "" ? {} : JSON.parse(argsText);
  } catch {
    mcpPanel.patch({
      toolRuns: { ...current.toolRuns, [key]: { running: false, result: null, error: "Invalid JSON" } },
    });
    return;
  }
  mcpPanel.patch({ toolRuns: { ...mcpPanel.get().toolRuns, [key]: { running: true, result: null, error: null } } });
  try {
    const { result } = await callMcpToolById(serverId, toolName, parsed);
    const state = mcpPanel.get();
    mcpPanel.patch({
      toolRuns: {
        ...state.toolRuns,
        [key]: { running: false, result: JSON.stringify(result, null, 2), error: null },
      },
    });
  } catch (e) {
    const state = mcpPanel.get();
    mcpPanel.patch({
      toolRuns: {
        ...state.toolRuns,
        [key]: { running: false, result: null, error: errorMessage(e) },
      },
    });
  }
}

export async function disconnectServer(id: string): Promise<void> {
  await disconnectMcpServerById(id);
  const current = mcpPanel.get();
  const tools = { ...current.tools };
  delete tools[id];
  const toolRuns = Object.fromEntries(
    Object.entries(current.toolRuns).filter(([key]) => !key.startsWith(`${id}:`)),
  );
  mcpPanel.patch({
    connections: {
      ...current.connections,
      [id]: { id, connected: false, error: null, toolCount: null },
    },
    tools,
    toolRuns,
    activeTool: { ...current.activeTool, [id]: null },
  });
}
