import { describe, expect, it } from "vitest";
import { resolveLinkAction, resolveExternalHref } from "@/lib/shared/external-link";

const BASE = "http://localhost:30141/";

function decide(
  overrides: Partial<Parameters<typeof resolveLinkAction>[0]> = {},
): ReturnType<typeof resolveLinkAction> {
  return resolveLinkAction({
    href: "https://example.com/docs",
    baseUrl: BASE,
    panelAvailable: true,
    ...overrides,
  });
}

describe("resolveLinkAction", () => {
  it("opens cross-origin http(s) links in the panel", () => {
    expect(decide()).toEqual({ action: "panel", url: "https://example.com/docs" });
    expect(decide({ href: "http://example.com/a?b=1#c" })).toEqual({
      action: "panel",
      url: "http://example.com/a?b=1#c",
    });
  });

  it("treats protocol-relative links as cross-origin", () => {
    expect(decide({ href: "//example.com/x" })).toEqual({ action: "panel", url: "http://example.com/x" });
  });

  it("keeps same-origin links and fragments on the default path", () => {
    expect(decide({ href: "/login" }).action).toBe("default");
    expect(decide({ href: "files?path=a" }).action).toBe("default");
    expect(decide({ href: "http://localhost:30141/sessions" }).action).toBe("default");
    expect(decide({ href: "#pi-login-form" }).action).toBe("default");
    expect(decide({ href: "   #top  " }).action).toBe("default");
  });

  it("keeps download anchors on the default path", () => {
    expect(decide({ download: true }).action).toBe("default");
  });

  it("leaves non-web schemes untouched", () => {
    expect(decide({ href: "mailto:someone@example.com" }).action).toBe("default");
    expect(decide({ href: "tel:+123" }).action).toBe("default");
    expect(decide({ href: "javascript:alert(1)" }).action).toBe("default");
    expect(decide({ href: "data:text/html,<p>hi</p>" }).action).toBe("default");
  });

  it("hands Ctrl/Cmd+Click to the system browser", () => {
    expect(decide({ ctrlKey: true }).action).toBe("external");
    expect(decide({ metaKey: true }).action).toBe("external");
    expect(decide({ ctrlKey: true }).url).toBe("https://example.com/docs");
  });

  it("does not let Shift or Alt change the default behavior", () => {
    expect(decide({ shiftKey: true }).action).toBe("panel");
    expect(decide({ altKey: true }).action).toBe("panel");
    expect(decide({ shiftKey: true, altKey: true }).action).toBe("panel");
  });

  it("falls back to window.open when the panel is unavailable", () => {
    expect(decide({ panelAvailable: false }).action).toBe("external");
  });

  it("no longer exempts target=_blank or named targets", () => {
    expect(decide({ target: "_blank" }).action).toBe("panel");
    expect(decide({ target: "preview" }).action).toBe("panel");
    expect(decide({ target: "_top" }).action).toBe("panel");
    expect(decide({ target: "_self" }).action).toBe("panel");
  });

  it("tolerates surrounding whitespace", () => {
    expect(decide({ href: "  https://example.com/a  " })).toEqual({
      action: "panel",
      url: "https://example.com/a",
    });
  });

  it("does nothing for anchors with nothing to open", () => {
    expect(decide({ href: "" }).action).toBe("default");
    expect(decide({ href: "   " }).action).toBe("default");
    expect(decide({ href: null }).action).toBe("default");
    expect(decide({ href: undefined }).action).toBe("default");
  });

  it("does nothing with an unusable base url", () => {
    expect(decide({ baseUrl: "not a url" }).action).toBe("default");
  });
});

describe("resolveExternalHref", () => {
  it("resolves cross-origin http(s) links for the external-link marker", () => {
    expect(resolveExternalHref({ href: "https://example.com/docs", baseUrl: BASE })).toBe(
      "https://example.com/docs",
    );
    expect(resolveExternalHref({ href: "//example.com/x", baseUrl: BASE })).toBe("http://example.com/x");
  });

  it("returns null for in-app routes, fragments, downloads and non-web schemes", () => {
    expect(resolveExternalHref({ href: "/login", baseUrl: BASE })).toBeNull();
    expect(resolveExternalHref({ href: "#top", baseUrl: BASE })).toBeNull();
    expect(resolveExternalHref({ href: "https://example.com", baseUrl: BASE, download: true })).toBeNull();
    expect(resolveExternalHref({ href: "mailto:a@b.c", baseUrl: BASE })).toBeNull();
    expect(resolveExternalHref({ href: "javascript:alert(1)", baseUrl: BASE })).toBeNull();
    expect(resolveExternalHref({ href: "", baseUrl: BASE })).toBeNull();
    expect(resolveExternalHref({ href: "https://example.com", baseUrl: "not a url" })).toBeNull();
  });
});
