// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { SandboxPolicySelect } from "@/components/sandbox/SandboxPolicySelect";
import { ExecutionSandboxPolicySelect } from "@/components/execution-config/ExecutionConfigControls";
import type { SandboxCapability } from "@/lib/shared/sandbox-capability";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const FULL: SandboxCapability = { backend: "bwrap", enforcement: "full", detail: null };
const PARTIAL: SandboxCapability = { backend: "acl", enforcement: "partial", detail: null };
const NONE: SandboxCapability = { backend: null, enforcement: "none", detail: "no sandbox backend" };

const POLICY: SandboxPolicy = { mode: "workspace-write", approval: "ask" };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  stubCapability(FULL);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

function stubCapability(capability: SandboxCapability): void {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ capability }), { status: 200 }));
}

async function render(element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
}

function click(target: Element | null): void {
  act(() => {
    (target as HTMLElement).click();
  });
}

function trigger(): HTMLButtonElement {
  const button = container.querySelector("button[aria-haspopup='menu']");
  if (!button) throw new Error("no trigger rendered");
  return button as HTMLButtonElement;
}

function menuItems(role: string): HTMLButtonElement[] {
  return [...container.querySelectorAll(`button[role='${role}']`)] as HTMLButtonElement[];
}

function modeButton(name: string): HTMLButtonElement {
  const found = menuItems("menuitemradio").find((button) => button.textContent?.includes(name));
  if (!found) throw new Error(`no mode offered: ${name}`);
  return found;
}

describe("SandboxPolicySelect", () => {
  it("offers the three modes behind a single trigger", async () => {
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange: () => {} }));
    expect(trigger().getAttribute("aria-label")).toBe("Sandbox mode: Write this project");

    click(trigger());

    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(menuItems("menuitemradio").map((button) => button.textContent)).toEqual([
      "Read-only",
      "Write this project",
      "Full access",
    ]);
  });

  it("reports the picked mode and leaves the approval policy alone", async () => {
    const onChange = vi.fn();
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange }));
    click(trigger());
    click(modeButton("Read-only"));

    expect(onChange).toHaveBeenCalledWith({ mode: "read-only", approval: "ask" });
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("shows the policy without offering a menu when the caller owns it", async () => {
    const onChange = vi.fn();
    await render(
      createElement(SandboxPolicySelect, { value: POLICY, onChange, readOnly: true }),
    );

    expect(trigger().getAttribute("aria-label")).toBe("Sandbox mode: Write this project");
    expect(trigger().getAttribute("aria-disabled")).toBe("true");
    click(trigger());

    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("[role='menu']")?.getAttribute("aria-hidden")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("collects the approval policy in the same control", async () => {
    const onChange = vi.fn();
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange }));
    click(trigger());

    const approval = menuItems("menuitemcheckbox")[0];
    expect(approval.textContent).toBe("Ask before approving");
    expect(approval.getAttribute("aria-checked")).toBe("true");

    click(approval);

    expect(onChange).toHaveBeenCalledWith({ mode: "workspace-write", approval: "never" });
  });

  it("leaves the approval policy out of the mode-only variant", async () => {
    const onChange = vi.fn();
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange, modeOnly: true }));
    click(trigger());

    expect(menuItems("menuitemcheckbox")).toHaveLength(0);

    click(modeButton("Read-only"));

    expect(onChange).toHaveBeenCalledWith({ mode: "read-only", approval: "ask" });
  });

  it("disables the modes this device cannot enforce and says why", async () => {
    stubCapability(NONE);
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange: () => {} }));
    click(trigger());

    expect(modeButton("Read-only").disabled).toBe(true);
    expect(modeButton("Write this project").disabled).toBe(true);
    expect(modeButton("Full access").disabled).toBe(false);
    expect(container.textContent).toContain("No sandbox on this device: commands do not run in this mode.");
  });

  it("keeps a partially enforced mode usable and says it is partial", async () => {
    stubCapability(PARTIAL);
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange: () => {} }));
    click(trigger());

    expect(modeButton("Read-only").disabled).toBe(false);
    expect(container.textContent).toContain(
      "Partial enforcement: writes outside this project can still get through.",
    );
  });

  it("paints no hover state through pointer handlers", async () => {
    await render(createElement(SandboxPolicySelect, { value: POLICY, onChange: () => {} }));
    const button = trigger();
    const before = button.getAttribute("style");

    act(() => {
      button.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

    expect(button.getAttribute("style")).toBe(before);
  });
});

describe("ExecutionSandboxPolicySelect", () => {
  it("shows one selector instead of a mode select plus an approval select", async () => {
    await render(createElement(ExecutionSandboxPolicySelect, { value: POLICY, onChange: () => {} }));

    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.querySelectorAll("button[aria-haspopup='menu']")).toHaveLength(1);
    expect(container.textContent).toContain("Sandbox mode");
    expect(trigger().textContent).toContain("Write this project");
  });

  it("states the current mode's caveat without opening the menu", async () => {
    stubCapability(NONE);
    await render(createElement(ExecutionSandboxPolicySelect, { value: POLICY, onChange: () => {} }));

    expect(container.textContent).toContain("No sandbox on this device: commands do not run in this mode.");
  });

  it("reports mode and approval changes as one policy", async () => {
    const onChange = vi.fn();
    await render(createElement(ExecutionSandboxPolicySelect, { value: POLICY, onChange }));

    click(trigger());
    click(modeButton("Full access"));
    expect(onChange).toHaveBeenCalledWith({ mode: "full-access", approval: "ask" });

    click(trigger());
    click(menuItems("menuitemcheckbox")[0]);
    expect(onChange).toHaveBeenCalledWith({ mode: "workspace-write", approval: "never" });
  });
});

describe("SandboxPolicySelect with a given option set", () => {
  const CHANNEL_OPTIONS = [
    { value: { mode: "full-access", approval: "never" } as SandboxPolicy, labelKey: "channels.sandboxFullAccess" },
    { value: { mode: "workspace-write", approval: "never" } as SandboxPolicy, labelKey: "channels.sandboxAutoDeny" },
  ];

  it("offers only the tiers it was handed, each as one sentence", async () => {
    await render(
      createElement(SandboxPolicySelect, {
        value: { mode: "workspace-write", approval: "never" },
        onChange: () => {},
        options: CHANNEL_OPTIONS,
      }),
    );
    click(trigger());

    expect(menuItems("menuitemradio").map((button) => button.textContent)).toEqual([
      "Full access",
      "Auto-deny risky actions",
    ]);
    expect(menuItems("menuitemcheckbox")).toHaveLength(0);
    expect(container.textContent).not.toContain("Read-only");
    expect(container.textContent).not.toContain("Ask before approving");
  });

  it("reports the whole policy of the tier that was picked", async () => {
    const onChange = vi.fn();
    await render(
      createElement(SandboxPolicySelect, {
        value: { mode: "full-access", approval: "never" },
        onChange,
        options: CHANNEL_OPTIONS,
      }),
    );
    click(trigger());
    click(modeButton("Auto-deny risky actions"));

    expect(onChange).toHaveBeenCalledWith({ mode: "workspace-write", approval: "never" });
  });

  it("marks the tier the channel is on", async () => {
    await render(
      createElement(SandboxPolicySelect, {
        value: { mode: "full-access", approval: "never" },
        onChange: () => {},
        options: CHANNEL_OPTIONS,
      }),
    );
    click(trigger());

    expect(modeButton("Full access").getAttribute("aria-checked")).toBe("true");
    expect(modeButton("Auto-deny risky actions").getAttribute("aria-checked")).toBe("false");
  });
});
