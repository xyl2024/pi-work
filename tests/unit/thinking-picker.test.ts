// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThinkingPicker, type ThinkingLevel } from "@/components/chat/ThinkingPicker";

vi.mock("@/hooks/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "en", setLocale: () => {}, toggleLocale: () => {} }),
}));

const TRACK_RECT: DOMRect = {
  x: 0,
  y: 0,
  left: 0,
  top: 0,
  right: 300,
  bottom: 30,
  width: 300,
  height: 30,
  toJSON: () => ({}),
};

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function Harness({
  initial,
  available,
  onChange,
}: {
  initial: ThinkingLevel;
  available: string[];
  onChange: (level: ThinkingLevel) => void;
}) {
  const [level, setLevel] = useState<ThinkingLevel>(initial);
  return createElement(ThinkingPicker, {
    thinkingLevel: level,
    availableThinkingLevels: available,
    onThinkingLevelChange: (next: ThinkingLevel) => {
      onChange(next);
      setLevel(next);
    },
  });
}

function mount(props: {
  thinkingLevel?: ThinkingLevel;
  onThinkingLevelChange?: (level: ThinkingLevel) => void;
  availableThinkingLevels?: string[] | null;
}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const onThinkingLevelChange = props.onThinkingLevelChange ?? vi.fn();
  act(() =>
    root?.render(
      createElement(Harness, {
        initial: props.thinkingLevel ?? "low",
        available: props.availableThinkingLevels ?? ["off", "low", "medium", "high", "max"],
        onChange: onThinkingLevelChange,
      }),
    ),
  );
  return { container, onThinkingLevelChange };
}

function openCard(host: HTMLElement): HTMLElement {
  const trigger = host.querySelector("button");
  expect(trigger).not.toBeNull();
  act(() => trigger?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const slider = document.querySelector<HTMLElement>('[role="slider"]');
  expect(slider).not.toBeNull();
  return slider as HTMLElement;
}

function press(target: HTMLElement, key: string) {
  act(() => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
}

describe("thinking picker slider", () => {
  it("opens a slider card from the trigger and closes on Escape", () => {
    const { container: host } = mount({ thinkingLevel: "low" });
    const slider = openCard(host);
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
    expect(slider.getAttribute("aria-valuetext")).toBe("low");
    expect(document.body.textContent).toContain("Faster");
    expect(document.body.textContent).toContain("Smarter");
    press(slider, "Escape");
    expect(document.querySelector('[role="slider"]')).toBeNull();
  });

  it("moves one rung per arrow key and stops at the ends", () => {
    const { container: host, onThinkingLevelChange } = mount({ thinkingLevel: "low" });
    const slider = openCard(host);
    press(slider, "ArrowRight");
    expect(onThinkingLevelChange).toHaveBeenLastCalledWith("medium");
    press(slider, "ArrowLeft");
    expect(onThinkingLevelChange).toHaveBeenLastCalledWith("low");
    press(slider, "Home");
    expect(onThinkingLevelChange).toHaveBeenLastCalledWith("off");
    press(slider, "End");
    expect(onThinkingLevelChange).toHaveBeenLastCalledWith("max");
  });

  it("ignores arrows that would leave the ladder", () => {
    const { container: host, onThinkingLevelChange } = mount({ thinkingLevel: "off" });
    const slider = openCard(host);
    press(slider, "ArrowLeft");
    expect(onThinkingLevelChange).not.toHaveBeenCalled();
  });

  it("commits the rung under the pointer on release", () => {
    const { container: host, onThinkingLevelChange } = mount({ thinkingLevel: "off" });
    const slider = openCard(host);
    slider.getBoundingClientRect = () => TRACK_RECT;
    act(() => slider.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 300, button: 0 })));
    act(() => slider.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 300, button: 0 })));
    expect(onThinkingLevelChange).toHaveBeenLastCalledWith("max");
  });

  it("closes when a pointer press lands outside the card", () => {
    const { container: host } = mount({ thinkingLevel: "low" });
    openCard(host);
    act(() => document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(document.querySelector('[role="slider"]')).toBeNull();
  });

  it("keeps the trigger scroll shortcut cycling levels", () => {
    const { container: host, onThinkingLevelChange } = mount({ thinkingLevel: "low" });
    const trigger = host.querySelector("button");
    act(() => trigger?.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 100 })));
    expect(onThinkingLevelChange).toHaveBeenLastCalledWith("medium");
  });

  it("draws the rail without stop dots", () => {
    const { container: host } = mount({ thinkingLevel: "low" });
    const slider = openCard(host);
    expect(slider.querySelectorAll("span")).toHaveLength(0);
    expect(slider.querySelector("canvas")).toBeNull();
  });

  it("lights the apex field only on the strongest rung", () => {
    const { container: host } = mount({ thinkingLevel: "max" });
    const slider = openCard(host);
    expect(slider.hasAttribute("data-apex")).toBe(true);
    expect(slider.querySelector("canvas")).not.toBeNull();
    press(slider, "ArrowLeft");
    expect(slider.hasAttribute("data-apex")).toBe(false);
    expect(slider.querySelector("canvas")).toBeNull();
  });
});
