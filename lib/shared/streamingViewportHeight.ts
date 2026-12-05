export const STREAMING_VIEWPORT_MAX_WINDOW_RATIO = 0.65;

export const STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX = 720;

export const STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX = 500;

export const STREAMING_VIEWPORT_MARGIN_BOTTOM_PX = 16;

export const STREAMING_VIEWPORT_MIN_HEIGHT_PX = 200;

export const STREAMING_VIEWPORT_MIN_WINDOW_RATIO = 0.3;

export interface StreamingViewportHeightInput {
  transcriptClientHeight: number;
  leadingSpaceHeight: number;
  tailSpaceHeight: number;
  windowHeight: number;
}

export function streamingViewportCeiling(windowHeight: number): number {
  return Math.min(
    windowHeight * STREAMING_VIEWPORT_MAX_WINDOW_RATIO,
    STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX,
  );
}

export function streamingViewportFloor(windowHeight: number): number {
  return Math.min(
    streamingViewportCeiling(windowHeight),
    Math.max(STREAMING_VIEWPORT_MIN_HEIGHT_PX, windowHeight * STREAMING_VIEWPORT_MIN_WINDOW_RATIO),
  );
}

export function resolveStreamingViewportHeight(input: StreamingViewportHeightInput): number {
  const room =
    input.transcriptClientHeight - input.leadingSpaceHeight - input.tailSpaceHeight;
  const ceiling = streamingViewportCeiling(input.windowHeight);
  const floor = Math.min(
    streamingViewportFloor(input.windowHeight),
    ceiling,
    input.transcriptClientHeight,
  );
  return Math.max(Math.min(room, ceiling), floor);
}
