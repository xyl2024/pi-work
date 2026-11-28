import type { ChannelStatus } from "@/lib/shared/channels/types";

export function channelStatusColor(status: ChannelStatus): string {
  switch (status) {
    case "connected":
      return "var(--accent)";
    case "expired":
      return "var(--error)";
    case "disabled":
      return "var(--text-muted)";
    case "pending":
      return "var(--warning)";
  }
}

export function channelStatusLabelKey(status: ChannelStatus): string {
  switch (status) {
    case "connected":
      return "channels.connected";
    case "expired":
      return "channels.expired";
    case "disabled":
      return "channels.disabled";
    case "pending":
      return "channels.pending";
  }
}
