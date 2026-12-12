import { beforeEach, describe, expect, it } from "vitest";
import {
  getBrowserPanelMemory,
  loadBrowserUrl,
  setBrowserPanelDraft,
  submitBrowserPanelDraft,
} from "@/lib/client/browser-panel-store";

const BASE = "http://localhost:30141/";

describe("browser-panel-store", () => {
  beforeEach(() => {
    setBrowserPanelDraft("");
  });

  it("loads a url, clearing any error", () => {
    submitBrowserPanelDraft("::::", BASE);
    expect(getBrowserPanelMemory().errorKey).not.toBeNull();
    const before = getBrowserPanelMemory().loadSeq;

    loadBrowserUrl("https://example.com/docs");
    const memory = getBrowserPanelMemory();
    expect(memory.loadedUrl).toBe("https://example.com/docs");
    expect(memory.errorKey).toBeNull();
    expect(memory.loadSeq).toBe(before + 1);
  });

  it("reloading bumps loadSeq so the iframe remounts", () => {
    loadBrowserUrl("https://example.com");
    const before = getBrowserPanelMemory().loadSeq;
    loadBrowserUrl("https://example.com");
    expect(getBrowserPanelMemory().loadSeq).toBe(before + 1);
  });

  it("keeps the typed draft as the single source of truth", () => {
    setBrowserPanelDraft("example.com/docs");
    expect(getBrowserPanelMemory().draft).toBe("example.com/docs");
  });

  it("typing clears a stale error", () => {
    submitBrowserPanelDraft("::::", BASE);
    expect(getBrowserPanelMemory().errorKey).not.toBeNull();
    setBrowserPanelDraft("h");
    expect(getBrowserPanelMemory().errorKey).toBeNull();
  });

  it("submitting an invalid draft records the error and keeps the draft", () => {
    setBrowserPanelDraft("::::");
    submitBrowserPanelDraft("::::", BASE);
    const memory = getBrowserPanelMemory();
    expect(memory.errorKey).toBe("Invalid address");
    expect(memory.draft).toBe("::::");
  });

  it("submitting a valid draft normalizes and loads it", () => {
    setBrowserPanelDraft("example.com/docs");
    submitBrowserPanelDraft("example.com/docs", BASE);
    const memory = getBrowserPanelMemory();
    expect(memory.errorKey).toBeNull();
    expect(memory.loadedUrl).toBe("http://example.com/docs");
    expect(memory.draft).toBe("http://example.com/docs");
  });
});
