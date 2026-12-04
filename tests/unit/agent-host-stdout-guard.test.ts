import { describe, expect, it } from "vitest";
import { installStdoutGuard } from "@/lib/server/agent-host/stdout-guard";

function fakeStream() {
  const written: string[] = [];
  return {
    written,
    write(chunk: string, callback?: () => void) {
      written.push(chunk);
      callback?.();
      return true;
    },
  };
}

describe("agent host stdout guard", () => {
  it("sends anything written to stdout to stderr instead", () => {
    const stdout = fakeStream();
    const stderr = fakeStream();
    const guard = installStdoutGuard({ stdout, stderr });

    stdout.write("a library bravely logs to stdout\n");

    expect(stdout.written).toEqual([]);
    expect(stderr.written).toEqual(["a library bravely logs to stdout\n"]);
    void guard;
  });

  it("keeps the protocol writer pointed at the real stdout", () => {
    const stdout = fakeStream();
    const stderr = fakeStream();
    const guard = installStdoutGuard({ stdout, stderr });

    stdout.write("noise\n");
    guard.writeProtocol('{"type":"host_status","status":"ready","at":0}\n');
    stdout.write("more noise\n");

    expect(stdout.written).toEqual(['{"type":"host_status","status":"ready","at":0}\n']);
    expect(stderr.written).toEqual(["noise\n", "more noise\n"]);
  });

  it("reports when the protocol write has been flushed", () => {
    const stdout = fakeStream();
    const stderr = fakeStream();
    const guard = installStdoutGuard({ stdout, stderr });
    let flushed = false;

    guard.writeProtocol("frame\n", () => {
      flushed = true;
    });

    expect(flushed).toBe(true);
  });
});
