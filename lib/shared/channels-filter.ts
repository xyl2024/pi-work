import type { ChannelRecord } from "./channels/types";
import { filterMainViewRows } from "./main-view-filter";

export function filterChannels(channels: readonly ChannelRecord[], query: string): ChannelRecord[] {
  return filterMainViewRows(channels, query, (channel) => [
    channel.name,
    channel.id,
    channel.userId ?? "",
  ]);
}
