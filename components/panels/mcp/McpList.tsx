"use client";

import { useEffect, useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import {
  discardMcpImport,
  refreshMcpConnections,
  reloadMcpServers,
  setMcpQuery,
  startMcpCreate,
  startMcpEdit,
  startMcpImport,
  useMcpPanel,
} from "@/lib/client/mcp-panel";
import type { McpServerConfig } from "@/lib/shared/mcp";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import { filterMcpServers } from "@/lib/shared/mcp-filter";

const textButtonStyle = {
  fontSize: 12,
  color: "var(--text-muted)",
  background: "none",
  border: "none",
  cursor: "pointer",
} as const;

const mutedTextStyle = {
  fontSize: 12,
  color: "var(--text-muted)",
} as const;

export function McpList() {
  const { t } = useI18n();
  const { view } = useMcpPanel();
  const { servers, loaded, loadError, query, selectedId, importing, connections } = view;

  useEffect(() => {
    void refreshMcpConnections();
  }, []);

  const visible = useMemo(
    () =>
      filterMcpServers(
        servers.map((server) => ({ ...server, description: mcpServerDescription(server) })),
        query,
      ),
    [servers, query],
  );

  return (
    <MainViewContainer>
      <MainViewHeader
        title={t("MCP services")}
        count={servers.length > 0 ? t("{n} servers", { n: servers.length }) : null}
        onNew={startMcpCreate}
        newLabel={t("New server")}
        actions={
          <button
            type="button"
            onClick={startMcpImport}
            style={textButtonStyle}
          >
            {t("Import JSON")}
          </button>
        }
        search={{
          value: query,
          onChange: setMcpQuery,
          placeholder: t("Search servers..."),
        }}
      />
      <MainViewList
        selectedId={selectedId}
        onSelect={(id) => {
          if (importing) discardMcpImport();
          startMcpEdit(id);
        }}
        groups={[
          {
            key: "all",
            title: "",
            count: visible.length,
            ids: visible.map((server) => server.id),
            rows: visible.map((server) => (
              <MainViewListRow
                key={server.id}
                id={server.id}
                name={server.name}
                nameSuffix={
                  <>
                    {connections[server.id]?.connected === true && (
                      <span style={mutedTextStyle}>
                        {t("{n} tools", { n: connections[server.id]?.toolCount ?? 0 })}
                      </span>
                    )}
                    <TypeBadge label={server.type === "local" ? t("Local") : t("Remote")} />
                    <StatusDot state={connections[server.id]?.connected === true ? "on" : "off"} />
                  </>
                }
                description={mcpServerDescription(server)}
                mono
              />
            )),
          },
        ]}
        listState={{
          loaded: mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: servers.length,
          visibleCount: visible.length,
          query,
        }}
        onRetry={reloadMcpServers}
        onClearSearch={() => setMcpQuery("")}
        empty={t("No MCP servers yet")}
      />
    </MainViewContainer>
  );
}

function mcpServerDescription(server: McpServerConfig): string {
  if (server.type === "local") {
    return [server.command, ...server.args].join(" ");
  }
  return server.url;
}

function StatusDot({ state }: { state: "on" | "off" }) {
  return (
    <span
      aria-label={state === "on" ? "connected" : "disconnected"}
      style={{
        width: 7,
        height: 7,
        borderRadius: 999,
        flexShrink: 0,
        background: state === "on" ? "var(--success)" : "var(--border)",
      }}
    />
  );
}

function TypeBadge({ label }: { label: string }) {
  return (
    <span
      style={{
        fontSize: 10,
        fontWeight: 600,
        color: "var(--text-muted)",
        border: "1px solid var(--border)",
        borderRadius: 999,
        padding: "1px 6px",
        lineHeight: 1.4,
      }}
    >
      {label}
    </span>
  );
}
