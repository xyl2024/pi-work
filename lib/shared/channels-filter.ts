import type { ChannelRecord } from "./channels/types";

function matches(channel: ChannelRecord, query: string): boolean {
  return (
    channel.name.toLowerCase().includes(query) ||
    channel.id.toLowerCase().includes(query) ||
    (channel.userId ?? "").toLowerCase().includes(query)
  );
}

export function filterChannels(channels: readonly ChannelRecord[], query: string): ChannelRecord[] {
  const normalized = query.trim().toLowerCase();
  if (normalized === "") return [...channels];
  return channels.filter((channel) => matches(channel, normalized));
}
