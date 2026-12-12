// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement, useCallback, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useOverlayHistory } from "@/hooks/useOverlayHistory";
import { escapeLayers } from "@/lib/client/escape-layer";
import type { OverlayLayerId, OverlayLayerScope } from "@/lib/shared/overlay-layers";

interface Harness {
  show(layer: OverlayLayerId): void;
  hide(layer: OverlayLayerId): void;
  closed: OverlayLayerId[];
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let baseline: number;

function HarnessView(props: { scope: OverlayLayerScope; harness: Harness; initial: OverlayLayerId[] }) {
  const { scope, harness, initial } = props;
  const [open, setOpen] = useState<OverlayLayerId[]>(initial);
  harness.show = (layer) => setOpen((prev) => (prev.includes(layer) ? prev : [...prev, layer]));
  harness.hide = (layer) => setOpen((prev) => prev.filter((item) => item !== layer));
  const state = useMemo(
    () => ({
      palette: open.includes("palette"),
      settings: open.includes("settings"),
      cwdSettings: open.includes("cwdSettings"),
      cwdPicker: open.includes("cwdPicker"),
      panelOverlay: open.includes("panelOverlay"),
      sidebarDrawer: open.includes("sidebarDrawer"),
      mainView: open.includes("mainView"),
    }),
    [open],
  );
  const closeLayer = useCallback(
    (layer: OverlayLayerId) => {
      harness.closed.push(layer);
      setOpen((prev) => prev.filter((item) => item !== layer));
    },
    [harness],
  );
  useOverlayHistory({ scope, open: state, onCloseLayer: closeLayer });
  return null;
}

function render(scope: OverlayLayerScope, initial: OverlayLayerId[] = []): Harness {
  const harness: Harness = { show: () => {}, hide: () => {}, closed: [] };
  act(() => {
    root.render(createElement(HarnessView, { scope, harness, initial }));
  });
  return harness;
}

function escape(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function holdsOverlayEntry(): boolean {
  return window.history.state?.piOverlay === true;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function back(): Promise<void> {
  act(() => {
    window.history.back();
  });
  await settle();
}

async function seekToLatestEntry(): Promise<void> {
  for (;;) {
    const moved = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        window.removeEventListener("popstate", onPop);
        resolve(false);
      }, 50);
      function onPop() {
        clearTimeout(timer);
        window.removeEventListener("popstate", onPop);
        resolve(true);
      }
      window.addEventListener("popstate", onPop);
      window.history.forward();
    });
    if (!moved) return;
  }
}

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await seekToLatestEntry();
  window.history.replaceState(null, "");
  baseline = window.history.length;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("overlay history entries", () => {
  it("puts a single entry on the stack however many layers open", () => {
    const harness = render("narrow");
    expect(window.history.length).toBe(baseline);

    act(() => harness.show("sidebarDrawer"));
    expect(window.history.length).toBe(baseline + 1);
    act(() => harness.show("settings"));
    expect(window.history.length).toBe(baseline + 1);
    expect(holdsOverlayEntry()).toBe(true);
  });

  it("gives the entry back when the last layer closes on its own", async () => {
    const harness = render("narrow");
    act(() => harness.show("settings"));
    expect(holdsOverlayEntry()).toBe(true);

    act(() => harness.hide("settings"));
    await settle();

    expect(holdsOverlayEntry()).toBe(false);
    expect(harness.closed).toEqual([]);
  });
});

describe("overlay back gesture", () => {
  it("closes the cwd panel before the layers below it", async () => {
    const harness = render("narrow", ["mainView", "cwdSettings"]);

    await back();

    expect(harness.closed).toEqual(["cwdSettings"]);
    expect(holdsOverlayEntry()).toBe(true);
  });

  it("closes the topmost layer instead of leaving the page", async () => {
    const harness = render("narrow");
    act(() => harness.show("sidebarDrawer"));
    act(() => harness.show("panelOverlay"));

    await back();

    expect(harness.closed).toEqual(["panelOverlay"]);
    expect(holdsOverlayEntry()).toBe(true);
  });

  it("closes one layer per gesture down to the empty stack", async () => {
    const harness = render("narrow", ["sidebarDrawer", "panelOverlay", "cwdPicker"]);

    await back();
    expect(harness.closed).toEqual(["cwdPicker"]);
    await back();
    expect(harness.closed).toEqual(["cwdPicker", "panelOverlay"]);
    await back();
    expect(harness.closed).toEqual(["cwdPicker", "panelOverlay", "sidebarDrawer"]);

    const entries = window.history.length;
    await back();
    expect(harness.closed).toEqual(["cwdPicker", "panelOverlay", "sidebarDrawer"]);
    expect(window.history.length).toBe(entries);
  });

  it("leaves the gesture alone while no layer is open", async () => {
    const harness = render("narrow");
    const seen: PopStateEvent[] = [];
    const listener = (event: PopStateEvent) => seen.push(event);
    window.addEventListener("popstate", listener);

    const event = new PopStateEvent("popstate");
    act(() => {
      window.dispatchEvent(event);
    });
    window.removeEventListener("popstate", listener);

    expect(seen).toEqual([event]);
    expect(event.defaultPrevented).toBe(false);
    expect(harness.closed).toEqual([]);
    expect(window.history.length).toBe(baseline);
    expect(holdsOverlayEntry()).toBe(false);
  });
});

describe("overlay escape", () => {
  it("closes the same layer a back gesture would close", () => {
    const harness = render("narrow", ["mainView", "sidebarDrawer", "settings", "cwdPicker"]);

    const event = escape();

    expect(harness.closed).toEqual(["settings"]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("closes the cwd panel on escape", () => {
    const harness = render("narrow", ["cwdSettings", "mainView"]);

    const event = escape();

    expect(harness.closed).toEqual(["cwdSettings"]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("stays out of the way of the layers that close themselves on escape", () => {
    const harness = render("narrow", ["settings", "cwdPicker", "palette"]);

    escape();

    expect(harness.closed).toEqual([]);
  });

  it("stands down while a nested escape layer is on top", () => {
    const harness = render("narrow", ["settings"]);
    const release = escapeLayers.push("icon-picker");

    escape();
    expect(harness.closed).toEqual([]);

    release();
    escape();
    expect(harness.closed).toEqual(["settings"]);
  });

  it("does nothing on escape while no layer is open", () => {
    const harness = render("narrow");

    const event = escape();

    expect(harness.closed).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("overlay scope", () => {
  it("writes no history for the drawer or the panel overlay in the wide layout", () => {
    const harness = render("wide");
    act(() => harness.show("sidebarDrawer"));
    act(() => harness.show("panelOverlay"));

    expect(window.history.length).toBe(baseline);
    expect(holdsOverlayEntry()).toBe(false);
    expect(escape().defaultPrevented).toBe(false);
    expect(harness.closed).toEqual([]);
  });

  it("still gives the main view its own entry in the wide layout", async () => {
    const harness = render("wide");
    act(() => harness.show("mainView"));
    expect(holdsOverlayEntry()).toBe(true);

    await back();

    expect(harness.closed).toEqual(["mainView"]);
  });
});
