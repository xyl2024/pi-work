import { describe, expect, it } from "vitest";
import {
  sessionExecutionIsCallerOwned,
  sessionExecutionOwnership,
} from "@/lib/shared/session-execution-ownership";

describe("session execution ownership", () => {
  it("takes what the server handed down", () => {
    expect(sessionExecutionOwnership({ executionOwnership: "caller" })).toBe("caller");
    expect(sessionExecutionOwnership({ executionOwnership: "session" })).toBe("session");
  });

  it("reads a channel session as caller-owned before the server answers", () => {
    expect(sessionExecutionOwnership({ source: "channel" })).toBe("caller");
    expect(sessionExecutionOwnership({ source: "web" })).toBe("session");
    expect(sessionExecutionOwnership(null)).toBe("session");
  });

  it("lets the server's answer win over the source guess", () => {
    expect(sessionExecutionOwnership({ executionOwnership: "session", source: "channel" })).toBe("session");
  });

  it("answers the caller-owned question for both inputs", () => {
    expect(sessionExecutionIsCallerOwned({ source: "channel" })).toBe(true);
    expect(sessionExecutionIsCallerOwned({ executionOwnership: "caller" })).toBe(true);
    expect(sessionExecutionIsCallerOwned({ executionOwnership: "session" })).toBe(false);
    expect(sessionExecutionIsCallerOwned(undefined)).toBe(false);
  });
});
