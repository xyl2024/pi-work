export const OPEN_CHANNELS = ["api", "h5"] as const;

export type OpenChannel = (typeof OPEN_CHANNELS)[number];

export const DEFAULT_OPEN_CHANNEL: OpenChannel = "api";

export const OPEN_CHANNEL_LABEL_KEYS: Record<OpenChannel, string> = {
  api: "API channel",
  h5: "H5 channel",
};

export function isOpenChannel(value: unknown): value is OpenChannel {
  return typeof value === "string" && (OPEN_CHANNELS as readonly string[]).includes(value);
}
