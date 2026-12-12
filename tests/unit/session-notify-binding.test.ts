import { describe, expect, it } from "vitest";
import { decideSessionNotifySave } from "@/lib/shared/session-notify-binding";

describe("decideSessionNotifySave", () => {
  it("persists the pick once the session exists", () => {
    expect(
      decideSessionNotifySave({ currentSessionId: "01a01ffa-023", pickedChannelId: "wx-1", savedSessionId: null }),
    ).toEqual({ kind: "persist", sessionId: "01a01ffa-023", channelId: "wx-1" });
  });

  it("skips before the session exists", () => {
    expect(decideSessionNotifySave({ currentSessionId: null, pickedChannelId: "wx-1", savedSessionId: null })).toEqual({
      kind: "skip",
    });
    expect(
      decideSessionNotifySave({ currentSessionId: undefined, pickedChannelId: "wx-1", savedSessionId: null }),
    ).toEqual({ kind: "skip" });
  });

  it("skips a missing pick", () => {
    expect(
      decideSessionNotifySave({ currentSessionId: "01a01ffa-023", pickedChannelId: null, savedSessionId: null }),
    ).toEqual({ kind: "skip" });
  });

  it("persists each session at most once", () => {
    expect(
      decideSessionNotifySave({
        currentSessionId: "01a01ffa-023",
        pickedChannelId: "wx-1",
        savedSessionId: "01a01ffa-023",
      }),
    ).toEqual({ kind: "skip" });
  });

  it("persists again for a different session", () => {
    expect(
      decideSessionNotifySave({
        currentSessionId: "01a01ffa-999",
        pickedChannelId: "wx-1",
        savedSessionId: "01a01ffa-023",
      }),
    ).toEqual({ kind: "persist", sessionId: "01a01ffa-999", channelId: "wx-1" });
  });
});
