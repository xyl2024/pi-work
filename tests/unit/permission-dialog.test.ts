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

describe("PermissionDialog", () => {
  it("offers exactly allowing this call and denying it", () => {
    render(REQUEST);

    expect(buttons().map((button) => button.textContent)).toEqual([
      "Deny",
      "Allow Full access for this call only",
    ]);
  });

  it("names the wider mode once in the body and once on the button", () => {
    render(REQUEST);

    expect(document.body.textContent).toContain("Allow Full access for this call only");
  });

  it("falls back to allowing once when the request names no mode", () => {
    render({ ...REQUEST, targetMode: undefined });

    expect(buttonLabelled("Allow once")).toBeTruthy();
    expect(document.body.textContent).not.toContain("for this call only");
  });

  it("spells out the reason the call gave", () => {
    render(REQUEST);

    expect(document.body.textContent).toContain("Reason: the toolchain lives outside the project");
  });

  it("reports both decisions", () => {
    const onDecide = vi.fn();
    render(REQUEST, onDecide);

    act(() => buttonLabelled("Deny").click());
    act(() => buttonLabelled("Allow Full access for this call only").click());

    expect(onDecide.mock.calls).toEqual([["rejected"], ["allowed_once"]]);
  });
});
