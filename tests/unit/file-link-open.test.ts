import { describe, expect, it, vi } from "vitest";
import { openFileLinkTarget } from "@/lib/client/file-link-open";

const TARGET = { path: "/repo/components/files", name: "files" };

function record() {
  return {
    openFile: vi.fn(),
    revealInExplorer: vi.fn(),
  };
}

describe("openFileLinkTarget", () => {
  it("reveals a directory in the explorer instead of opening a panel", async () => {
    const openers = record();

    const result = await openFileLinkTarget(TARGET, {
      isDirectory: async () => true,
      ...openers,
    });

    expect(result).toBe("revealed");
    expect(openers.revealInExplorer).toHaveBeenCalledWith("/repo/components/files");
    expect(openers.openFile).not.toHaveBeenCalled();
  });

  it("opens a file in the panel, keeping its line anchor", async () => {
    const openers = record();

    const result = await openFileLinkTarget(
      { path: "/repo/src/a.ts", name: "a.ts", line: 56 },
      { isDirectory: async () => false, ...openers },
    );

    expect(result).toBe("opened");
    expect(openers.openFile).toHaveBeenCalledWith("/repo/src/a.ts", "a.ts", 56);
    expect(openers.revealInExplorer).not.toHaveBeenCalled();
  });

  it("falls back to opening when the path cannot be probed", async () => {
    const openers = record();

    const result = await openFileLinkTarget(TARGET, {
      isDirectory: async () => {
        throw new Error("HTTP 404");
      },
      ...openers,
    });

    expect(result).toBe("opened");
    expect(openers.openFile).toHaveBeenCalledWith("/repo/components/files", "files", undefined);
  });

  it("opens a directory when the surface has no explorer to reveal it in", async () => {
    const openers = record();

    const result = await openFileLinkTarget(TARGET, {
      isDirectory: async () => true,
      openFile: openers.openFile,
    });

    expect(result).toBe("opened");
    expect(openers.openFile).toHaveBeenCalledWith("/repo/components/files", "files", undefined);
  });
});
