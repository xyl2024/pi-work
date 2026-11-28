import { describe, expect, it } from "vitest";
import {
  STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX,
  STREAMING_VIEWPORT_MAX_WINDOW_RATIO,
  resolveStreamingViewportHeight,
  streamingViewportCeiling,
} from "@/lib/shared/streamingViewportHeight";

describe("resolveStreamingViewportHeight", () => {
  it("hands the viewport what the transcript has left above and below it", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 700,
        leadingSpaceHeight: 128,
        tailSpaceHeight: 96,
        windowHeight: 1080,
      }),
    ).toBe(476);
  });

  it("never grows past the room that keeps the last user message on screen", () => {
    const leadingSpaceHeight = 300;
    const tailSpaceHeight = 96;
    const height = resolveStreamingViewportHeight({
      transcriptClientHeight: 700,
      leadingSpaceHeight,
      tailSpaceHeight,
      windowHeight: 1080,
    });
    expect(height + leadingSpaceHeight + tailSpaceHeight).toBeLessThanOrEqual(700);
  });

  it("gives up its own height rather than hiding the user message on a short transcript", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 400,
        leadingSpaceHeight: 280,
        tailSpaceHeight: 96,
        windowHeight: 600,
      }),
    ).toBe(24);
  });

  it("collapses to zero when the user message and the tail already fill the transcript", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 400,
        leadingSpaceHeight: 400,
        tailSpaceHeight: 96,
        windowHeight: 600,
      }),
    ).toBe(0);
  });

  it("stops at the window-relative ceiling on tall screens", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 4000,
        leadingSpaceHeight: 0,
        tailSpaceHeight: 0,
        windowHeight: 1080,
      }),
    ).toBe(1080 * STREAMING_VIEWPORT_MAX_WINDOW_RATIO);
  });

  it("stops at the absolute ceiling on very tall screens", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 4000,
        leadingSpaceHeight: 0,
        tailSpaceHeight: 0,
        windowHeight: 2160,
      }),
    ).toBe(STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX);
  });

  it("treats a transcript without user message or tail as fully available", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 600,
        leadingSpaceHeight: 0,
        tailSpaceHeight: 0,
        windowHeight: 1080,
      }),
    ).toBe(600);
  });
});

describe("streamingViewportCeiling", () => {
  it("follows the window on a laptop", () => {
    expect(streamingViewportCeiling(1080)).toBe(702);
  });

  it("stops at the absolute ceiling on a very tall window", () => {
    expect(streamingViewportCeiling(2160)).toBe(STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX);
  });
});
