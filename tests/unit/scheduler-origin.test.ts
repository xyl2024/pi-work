import { describe, expect, it } from "vitest";
import { sessionShortId, taskOrigin } from "@/lib/shared/scheduler-origin";

describe("task origin", () => {
  it("reads the session id out of an agent source", () => {
    expect(taskOrigin("agent:9f1c2d3e-aaaa-bbbb")).toEqual({
      kind: "agent",
      sessionId: "9f1c2d3e-aaaa-bbbb",
    });
  });

  it("keeps an agent source that carries no session id", () => {
    expect(taskOrigin("agent:")).toEqual({ kind: "agent", sessionId: null });
  });

  it("treats the ui source as created in the ui", () => {
    expect(taskOrigin("ui")).toEqual({ kind: "ui" });
  });

  it("treats legacy empty sources as created in the ui", () => {
    expect(taskOrigin("")).toEqual({ kind: "ui" });
    expect(taskOrigin("   ")).toEqual({ kind: "ui" });
    expect(taskOrigin(null)).toEqual({ kind: "ui" });
    expect(taskOrigin(undefined)).toEqual({ kind: "ui" });
  });

  it("does not claim an unknown source came from a conversation", () => {
    expect(taskOrigin("open-api")).toEqual({ kind: "ui" });
  });
});

describe("session short id", () => {
  it("clamps a long session id to its first eight characters", () => {
    expect(sessionShortId("9f1c2d3e-aaaa-bbbb-cccc")).toBe("9f1c2d3e");
  });

  it("leaves a short session id alone", () => {
    expect(sessionShortId("abc123")).toBe("abc123");
  });
});
