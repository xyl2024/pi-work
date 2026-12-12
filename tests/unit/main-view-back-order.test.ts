// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));

import { act, createElement, useCallback, useMemo, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MainViewMasterDetail } from "@/components/panels/MainViewMasterDetail";
import { MainViewPopProvider, type MainViewPopHandler } from "@/components/main-view/MainViewPop";
import { useOverlayHistory } from "@/hooks/useOverlayHistory";
import type { OverlayLayerId } from "@/lib/shared/overlay-layers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  window.history.replaceState(null, "");
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function back(): Promise<void> {
  let fired = false;
  const onPop = () => {
    fired = true;
  };
  window.addEventListener("popstate", onPop, { once: true });
  act(() => {
    window.history.back();
  });
  try {
    await vi.waitFor(() => expect(fired).toBe(true), { timeout: 5_000 });
  } finally {
    window.removeEventListener("popstate", onPop);
  }
  await settle();
}

interface Harness {
  exits: number;
  pop: () => boolean;
}

function MainViewHost({ harness, withDetail }: { harness: Harness; withDetail: boolean }) {
  const popRef = useRef<MainViewPopHandler | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hasDetail, setHasDetail] = useState(withDetail);
  harness.pop = () => popRef.current?.() ?? false;

  const onClearDetail = useCallback(() => setHasDetail(false), []);
  const onExit = useCallback(() => {
    harness.exits += 1;
  }, [harness]);

  const closeLayer = useCallback(
    (layer: OverlayLayerId) => {
      if (layer !== "mainView") return;
      if (popRef.current?.() === true) return;
      onExit();
    },
    [onExit],
  );

  const open = useMemo(
    () => ({
      palette: false,
      settings: false,
      cwdSettings: false,
      cwdPicker: false,
      panelOverlay: false,
      sidebarDrawer: false,
      mainView: true,
    }),
    [],
  );

  useOverlayHistory({ scope: "narrow", open, onCloseLayer: closeLayer });

  return createElement(
    MainViewPopProvider,
    { target: popRef },
    createElement(MainViewMasterDetail, {
      containerRef,
      titleKey: null,
      onBack: null,
      list: createElement("div", { "data-list": "" }, "list"),
      detail: () => createElement("div", { "data-detail": "" }, "detail"),
      hasDetail,
      onClearDetail,
      onExit,
    }),
  );
}

function render(withDetail = true): Harness {
  const harness: Harness = { exits: 0, pop: () => false };
  act(() => {
    root.render(createElement(MainViewHost, { harness, withDetail }));
  });
  return harness;
}

function visibleDetail(): Element | null {
  return container.querySelector("[data-detail]");
}

describe("what a back gesture closes inside a main view", () => {
  it("clears the open detail instead of leaving the main view", async () => {
    const harness = render(true);
    expect(visibleDetail()).not.toBeNull();

    await back();

    expect(visibleDetail()).toBeNull();
    expect(harness.exits).toBe(0);
    expect(window.history.state?.piOverlay).toBe(true);

    await back();

    expect(harness.exits).toBe(1);
  });

  it("leaves the main view straight away when the list is showing", async () => {
    const harness = render(false);

    await back();

    expect(harness.exits).toBe(1);
  });
});

describe("main view pop handler", () => {
  it("consumes the step while it still has a detail to clear", () => {
    const harness = render(true);

    let consumed = false;
    act(() => {
      consumed = harness.pop();
    });

    expect(consumed).toBe(true);
    expect(visibleDetail()).toBeNull();
  });

  it("hands the step over once it is back on its list", () => {
    const harness = render(false);

    expect(harness.pop()).toBe(false);
  });
});
