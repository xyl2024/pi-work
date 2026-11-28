import { describe, expect, it } from "vitest";

import {
  H5_BLOCKAGE_KINDS,
  H5_NOTICE_KINDS,
  h5BlockageCopy,
  h5BlockageOf,
  h5NoticeCopy,
  h5NoticeOfError,
  h5PresenceFromRegister,
} from "@/lib/shared/h5-blockage";

describe("h5 blockage", () => {
  it("blocks nothing while the page is healthy", () => {
    expect(h5BlockageOf({ ended: false, bindError: null })).toBeNull();
  });

  it("offers only the way back to the list once the session has ended", () => {
    expect(h5BlockageOf({ ended: true, bindError: null })).toEqual({
      kind: "session_ended",
      exits: ["back_to_list"],
    });
  });

  it("keeps the ended session in front when a bind error is still around", () => {
    expect(h5BlockageOf({ ended: true, bindError: "session_in_use" })?.kind).toBe("session_ended");
  });

  it("names the conflict when another page already holds the session", () => {
    expect(h5BlockageOf({ ended: false, bindError: "session_in_use" })).toEqual({
      kind: "session_in_use",
      exits: ["back_to_list"],
    });
  });

  it("says a missing session is gone and lets the visitor go back", () => {
    expect(h5BlockageOf({ ended: false, bindError: "session_not_found" })).toEqual({
      kind: "session_not_found",
      exits: ["back_to_list"],
    });
  });

  it("treats any other bind failure as retriable", () => {
    expect(h5BlockageOf({ ended: false, bindError: "http_500" })).toEqual({
      kind: "session_unavailable",
      exits: ["retry", "back_to_list"],
    });
  });

  it("maps a full queue and a full house to their own notices", () => {
    expect(h5NoticeOfError("queue_full")).toBe("queue_full");
    expect(h5NoticeOfError("busy")).toBe("busy");
    expect(h5NoticeOfError("http_500")).toBeNull();
    expect(h5NoticeOfError(null)).toBeNull();
  });

  it("gives every blockage and notice a sentence of its own", () => {
    for (const kind of H5_BLOCKAGE_KINDS) {
      const copy = h5BlockageCopy(kind);
      expect(copy.title.length).toBeGreaterThan(0);
      expect(copy.detail.length).toBeGreaterThan(0);
    }
    for (const kind of H5_NOTICE_KINDS) {
      expect(h5NoticeCopy(kind).length).toBeGreaterThan(0);
    }
  });

  it("lets a page in only when the presence call was accepted", () => {
    expect(h5PresenceFromRegister(true, null)).toBe("active");
    expect(h5PresenceFromRegister(false, "busy")).toBe("busy");
    expect(h5PresenceFromRegister(false, "not_found")).toBe("unavailable");
  });
});
