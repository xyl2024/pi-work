import { describe, expect, it } from "vitest";
import { normalizeBrowserUrl } from "@/lib/shared/browser-url";

const SELF_ORIGIN = "http://127.0.0.1:3210";

describe("normalizeBrowserUrl", () => {
  it("prefixes http when the protocol is omitted", () => {
    expect(normalizeBrowserUrl("localhost:3000", SELF_ORIGIN)).toEqual({
      ok: true,
      url: "http://localhost:3000/",
    });
  });

  it("keeps explicit protocols, ports, paths and queries", () => {
    expect(
      normalizeBrowserUrl("http://127.0.0.1:5173/path?q=1", SELF_ORIGIN),
    ).toEqual({
      ok: true,
      url: "http://127.0.0.1:5173/path?q=1",
    });
    expect(
      normalizeBrowserUrl("https://example.com/docs?a=1", SELF_ORIGIN),
    ).toEqual({
      ok: true,
      url: "https://example.com/docs?a=1",
    });
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeBrowserUrl("  localhost:3000  ", SELF_ORIGIN)).toEqual({
      ok: true,
      url: "http://localhost:3000/",
    });
  });

  it("rejects empty input", () => {
    expect(normalizeBrowserUrl("", SELF_ORIGIN)).toEqual({
      ok: false,
      errorKey: "Enter an address",
    });
    expect(normalizeBrowserUrl("   ", SELF_ORIGIN)).toEqual({
      ok: false,
      errorKey: "Enter an address",
    });
  });

  it("rejects non-web schemes without applying the http prefix", () => {
    for (const raw of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "ftp://example.com",
      "ws://example.com",
      "about:blank",
      "mailto:a@b.c",
      "tel:+123",
    ]) {
      expect(normalizeBrowserUrl(raw, SELF_ORIGIN)).toEqual({
        ok: false,
        errorKey: "Unsupported address protocol",
      });
    }
  });

  it("rejects addresses that do not parse", () => {
    expect(normalizeBrowserUrl("http://", SELF_ORIGIN)).toEqual({
      ok: false,
      errorKey: "Invalid address",
    });
  });

  it("rejects the app's own origin", () => {
    expect(
      normalizeBrowserUrl("http://127.0.0.1:3210/chat", SELF_ORIGIN),
    ).toEqual({
      ok: false,
      errorKey: "Pi Work cannot be opened here",
    });
  });
});
