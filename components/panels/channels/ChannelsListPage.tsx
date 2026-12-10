"use client";

import { useCallback, useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import { filterChannels } from "@/lib/shared/channels-filter";
import {
  openChannelDetail,
  openChannelForm,
  reloadChannels,
  setChannelsQuery,
  toggleChannelEnabled,
  useChannelsPanel,
} from "@/lib/client/channels-panel";
import { requestMainViewLeave } from "@/lib/client/main-view-leave";
import { channelStatusColor, channelStatusLabelKey } from "./channelStatus";

export function ChannelsListPage() {
  const { t } = useI18n();
  const { view } = useChannelsPanel();
  const { channels, loaded, loadError, selectedChannelId, query, busy } = view;

  const visible = useMemo(() => filterChannels(channels, query), [channels, query]);

  const selectChannel = useCallback(
    (channelId: string) => {
      if (channelId === selectedChannelId) return;
      void requestMainViewLeave({ view: "channels", intent: "select_object" }).then((left) => {
        if (left) openChannelDetail(channelId);
      });
    },
    [selectedChannelId],
  );

  return (
    <MainViewContainer>
      <MainViewHeader
        title={t("WeChat connections")}
        count={channels.length > 0 ? t("{n} channels", { n: channels.length }) : null}
        onNew={openChannelForm}
        newLabel={t("New channel")}
        search={{
          value: query,
          onChange: setChannelsQuery,
          placeholder: t("Search channels..."),
        }}
      />
      <MainViewList
        ids={visible.map((channel) => channel.id)}
        rows={visible.map((channel) => {
          const enabled = channel.status !== "disabled";
          const toggleable = channel.status === "connected" || channel.status === "disabled";
          return (
            <MainViewListRow
              key={channel.id}
              id={channel.id}
              name={channel.name}
              description={channel.userId ?? t("channels.notScanned")}
              dot={{
                color: channelStatusColor(channel.status),
                label: t(channelStatusLabelKey(channel.status)),
              }}
              trailing={
                <ToggleSwitch
                  size="sm"
                  on={enabled}
                  disabled={busy || !toggleable}
                  label={enabled ? t("channels.disable") : t("channels.enable")}
                  onChange={(next) => void toggleChannelEnabled(channel.id, next)}
                />
              }
            />
          );
        })}
        selectedId={selectedChannelId}
        onSelect={selectChannel}
        listState={{
          loaded: mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: channels.length,
          visibleCount: visible.length,
          query,
        }}
        onRetry={reloadChannels}
        onClearSearch={() => setChannelsQuery("")}
        empty={t("channels.noChannels")}
        ariaLabel={t("WeChat connections")}
      />
    </MainViewContainer>
  );
}
