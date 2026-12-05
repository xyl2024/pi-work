import { describe, expect, it } from "vitest";
import {
  STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX,
  STREAMING_VIEWPORT_MAX_WINDOW_RATIO,
  STREAMING_VIEWPORT_MIN_HEIGHT_PX,
  STREAMING_VIEWPORT_MIN_WINDOW_RATIO,
  resolveStreamingViewportHeight,
  streamingViewportCeiling,
  streamingViewportFloor,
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

  it("never grows past the room while the room still beats the floor", () => {
    const leadingSpaceHeight = 100;
    const tailSpaceHeight = 96;
    const height = resolveStreamingViewportHeight({
      transcriptClientHeight: 700,
      leadingSpaceHeight,
      tailSpaceHeight,
      windowHeight: 1080,
    });
    expect(height + leadingSpaceHeight + tailSpaceHeight).toBeLessThanOrEqual(700);
  });

  it("keeps the floor above the room once the user message outgrows it", () => {
    const leadingSpaceHeight = 300;
    const tailSpaceHeight = 96;
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 700,
        leadingSpaceHeight,
        tailSpaceHeight,
        windowHeight: 1080,
      }),
    ).toBe(streamingViewportFloor(1080));
  });

  it("keeps a readable floor instead of giving up all of its height", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 400,
        leadingSpaceHeight: 280,
        tailSpaceHeight: 96,
        windowHeight: 600,
      }),
    ).toBe(STREAMING_VIEWPORT_MIN_HEIGHT_PX);
  });

  it("keeps the floor even when the user message and the tail already fill the transcript", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 400,
        leadingSpaceHeight: 400,
        tailSpaceHeight: 96,
        windowHeight: 600,
      }),
    ).toBe(STREAMING_VIEWPORT_MIN_HEIGHT_PX);
  });

  it("never hands out a floor taller than the transcript itself", () => {
    expect(
      resolveStreamingViewportHeight({
        transcriptClientHeight: 120,
        leadingSpaceHeight: 240,
        tailSpaceHeight: 96,
        windowHeight: 1080,
      }),
    ).toBe(120);
  });

  it("keeps the floor below the ceiling on a short window", () => {
    const height = resolveStreamingViewportHeight({
      transcriptClientHeight: 900,
      leadingSpaceHeight: 900,
      tailSpaceHeight: 0,
      windowHeight: 320,
    });
    expect(height).toBeLessThanOrEqual(streamingViewportCeiling(320));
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

describe("streamingViewportFloor", () => {
  it("never drops below the minimum height", () => {
    expect(streamingViewportFloor(600)).toBe(STREAMING_VIEWPORT_MIN_HEIGHT_PX);
  });

  it("grows with the window once thirty percent beats the minimum", () => {
    expect(streamingViewportFloor(1080)).toBe(1080 * STREAMING_VIEWPORT_MIN_WINDOW_RATIO);
  });

  it("stays under the ceiling on a very tall window", () => {
    expect(streamingViewportFloor(2160)).toBe(2160 * STREAMING_VIEWPORT_MIN_WINDOW_RATIO);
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
