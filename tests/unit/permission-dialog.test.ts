// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { PermissionDialog } from "@/components/chat/PermissionDialog";
import type { PendingPermissionRequest } from "@/hooks/usePendingPermissions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REQUEST: PendingPermissionRequest = {
  toolCallId: "call-1",
  command: "echo hi",
  targetMode: "full-access",
  justification: "the toolchain lives outside the project",
  sessionId: "session-1",
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container.remove();
});

function render(request: PendingPermissionRequest, onDecide = () => {}): void {
  act(() => {
    root.render(createElement(I18nProvider, null, createElement(PermissionDialog, { request, onDecide })));
  });
}

function buttons(): HTMLButtonElement[] {
  return [...document.querySelectorAll("button")] as HTMLButtonElement[];
}

function buttonLabelled(label: string): HTMLButtonElement {
  const found = buttons().find((button) => button.textContent === label);
  if (!found) throw new Error(`no button labelled ${label}`);
  return found;
}

function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

describe("PermissionDialog", () => {
  it("offers denying, allowing this call, and allowing the whole session", () => {
    render(REQUEST);

    expect(buttons().map((button) => button.textContent)).toEqual([
      "Deny",
      "Allow Full access for this call only",
      "Allow Full access for this session",
    ]);
  });

  it("names the mode the session approval really grants", () => {
    render({ ...REQUEST, targetMode: "workspace-write" });

    expect(buttons().map((button) => button.textContent)).toEqual([
      "Deny",
      "Allow Write this project for this call only",
      "Allow Write this project for this session",
    ]);
    expect(document.body.textContent).not.toContain("Full access");
  });

  it("says the third button covers this session and not just this call", () => {
    render(REQUEST);

    expect(document.body.textContent).toContain(
      "This session runs at this mode from now on, without asking again.",
    );
  });

  it("offers no session-wide approval when the request names no mode", () => {
    render({ ...REQUEST, targetMode: undefined });

    expect(buttons().map((button) => button.textContent)).toEqual(["Deny", "Allow once"]);
    expect(document.body.textContent).not.toContain("for this session");
    expect(document.body.textContent).not.toContain("from now on");
  });

  it("puts the default focus on allowing this call only", () => {
    render(REQUEST);

    expect(document.activeElement).toBe(buttonLabelled("Allow Full access for this call only"));
  });

  it("keeps Escape on denying and Enter on allowing this call only", () => {
    const onDecide = vi.fn();
    render(REQUEST, onDecide);

    press("Escape");
    press("Enter");

    expect(onDecide.mock.calls).toEqual([["rejected"], ["allowed_once"]]);
  });

  it("reports all three decisions", () => {
    const onDecide = vi.fn();
    render(REQUEST, onDecide);

    act(() => buttonLabelled("Deny").click());
    act(() => buttonLabelled("Allow Full access for this call only").click());
    act(() => buttonLabelled("Allow Full access for this session").click());

    expect(onDecide.mock.calls).toEqual([["rejected"], ["allowed_once"], ["allowed_session"]]);
  });

  it("spells out the reason the call gave", () => {
    render(REQUEST);

    expect(document.body.textContent).toContain("Reason: the toolchain lives outside the project");
  });
});
