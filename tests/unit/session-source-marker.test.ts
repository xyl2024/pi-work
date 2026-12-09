import { describe, expect, it } from "vitest";
import {
  DEFAULT_SESSION_SOURCE,
  SESSION_SOURCE_ENTRY_TYPE,
  buildSessionSourceMarkerData,
  isBackgroundSessionSource,
  isSessionSourceMarkerData,
  matchesSessionSources,
  parseSessionSourceList,
  runtimeSourceToSessionSource,
  sessionSourceOf,
} from "@/lib/shared/session-source-marker";

describe("session source marker", () => {
  it("stores the source under its own entry type", () => {
    expect(SESSION_SOURCE_ENTRY_TYPE).toBe("pi_work_session_source");
  });

  it("builds a versioned marker for each source kind", () => {
    expect(buildSessionSourceMarkerData("web")).toEqual({ version: 1, source: "web" });
    expect(buildSessionSourceMarkerData("h5")).toEqual({ version: 1, source: "h5" });
    expect(buildSessionSourceMarkerData("scheduled")).toEqual({ version: 1, source: "scheduled" });
    expect(buildSessionSourceMarkerData("subagent")).toEqual({ version: 1, source: "subagent" });
    expect(buildSessionSourceMarkerData("channel")).toEqual({ version: 1, source: "channel" });
  });

  it("keeps the channel id on a channel marker only", () => {
    expect(buildSessionSourceMarkerData("channel", "chan-1")).toEqual({
      version: 1,
      source: "channel",
      channelId: "chan-1",
    });
    expect(buildSessionSourceMarkerData("web", "chan-1")).toEqual({ version: 1, source: "web" });
    expect(buildSessionSourceMarkerData("channel", null)).toEqual({ version: 1, source: "channel" });
  });

  it("accepts a marker with a channel id and rejects a non string one", () => {
    expect(isSessionSourceMarkerData({ version: 1, source: "channel", channelId: "chan-1" })).toBe(true);
    expect(isSessionSourceMarkerData({ version: 1, source: "channel", channelId: 7 })).toBe(false);
  });

  it("accepts only version 1 markers with a known source", () => {
    expect(isSessionSourceMarkerData({ version: 1, source: "h5" })).toBe(true);
    expect(isSessionSourceMarkerData({ version: 2, source: "h5" })).toBe(false);
    expect(isSessionSourceMarkerData({ version: 1, source: "scheduled" })).toBe(true);
    expect(isSessionSourceMarkerData({ version: 1, source: "subagent" })).toBe(true);
    expect(isSessionSourceMarkerData({ version: 1, source: "telegram" })).toBe(false);
    expect(isSessionSourceMarkerData({ version: 1 })).toBe(false);
    expect(isSessionSourceMarkerData(null)).toBe(false);
    expect(isSessionSourceMarkerData("web")).toBe(false);
  });

  it("persists every runtime source", () => {
    expect(runtimeSourceToSessionSource("user")).toBe("web");
    expect(runtimeSourceToSessionSource("h5")).toBe("h5");
    expect(runtimeSourceToSessionSource("scheduled")).toBe("scheduled");
    expect(runtimeSourceToSessionSource("subagent")).toBe("subagent");
    expect(runtimeSourceToSessionSource("channel")).toBe("channel");
  });

  it("keeps a channel session in the foreground", () => {
    expect(isBackgroundSessionSource("channel")).toBe(false);
    expect(isBackgroundSessionSource("scheduled")).toBe(true);
    expect(isBackgroundSessionSource("subagent")).toBe(true);
    expect(isBackgroundSessionSource("dreaming")).toBe(true);
    expect(isBackgroundSessionSource("user")).toBe(false);
  });

  it("treats a missing source as the web source", () => {
    expect(DEFAULT_SESSION_SOURCE).toBe("web");
    expect(sessionSourceOf(undefined)).toBe("web");
    expect(sessionSourceOf("h5")).toBe("h5");
  });

  it("parses a comma separated source list", () => {
    expect(parseSessionSourceList("web,h5")).toEqual(["web", "h5"]);
    expect(parseSessionSourceList(" h5 , web , h5 ")).toEqual(["h5", "web"]);
    expect(parseSessionSourceList("h5")).toEqual(["h5"]);
    expect(parseSessionSourceList(null)).toBeNull();
    expect(parseSessionSourceList("")).toBeNull();
    expect(parseSessionSourceList(" , ")).toBeNull();
    expect(parseSessionSourceList("web,h5,scheduled,subagent")).toEqual([
      "web",
      "h5",
      "scheduled",
      "subagent",
    ]);
    expect(parseSessionSourceList("channel")).toEqual(["channel"]);
    expect(parseSessionSourceList("web,telegram")).toBeUndefined();
    expect(parseSessionSourceList("cli")).toBeUndefined();
  });

  it("filters sessions by source, counting missing markers as web", () => {
    expect(matchesSessionSources(undefined, ["web", "h5"])).toBe(true);
    expect(matchesSessionSources(undefined, ["web"])).toBe(true);
    expect(matchesSessionSources(undefined, ["h5"])).toBe(false);
    expect(matchesSessionSources("h5", ["h5"])).toBe(true);
    expect(matchesSessionSources("h5", ["web"])).toBe(false);
    expect(matchesSessionSources("scheduled", ["web", "h5"])).toBe(false);
    expect(matchesSessionSources("subagent", ["web", "h5"])).toBe(false);
    expect(matchesSessionSources("scheduled", ["scheduled"])).toBe(true);
    expect(matchesSessionSources("web", null)).toBe(true);
    expect(matchesSessionSources("web", [])).toBe(true);
  });
});
