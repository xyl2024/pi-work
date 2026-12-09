// @vitest-environment jsdom

import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useInstantSave, type InstantSaveBinding } from "@/hooks/useInstantSave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface ProbeProps {
  initial: string;
  stored?: string;
  write: (value: string) => Promise<void>;
}

const handle: { current: InstantSaveBinding<string> | null } = { current: null };
let container: HTMLDivElement;
let root: Root;

function Probe({ initial, stored, write }: ProbeProps) {
  const instant = useInstantSave<string>({ initial, stored, write, report: () => {} });
  useEffect(() => {
    handle.current = instant;
  }, [instant]);
  return createElement("span", null, instant.value);
}

function binding(): InstantSaveBinding<string> {
  if (handle.current === null) throw new Error("instant save probe not rendered");
  return handle.current;
}

async function render(props: ProbeProps): Promise<void> {
  await act(async () => {
    root.render(createElement(Probe, props));
  });
}

async function set(value: string): Promise<void> {
  await act(async () => {
    binding().set(value);
  });
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  handle.current = null;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  handle.current = null;
});

describe("use instant save", () => {
  it("writes the pending draft when the section unmounts before the debounce", async () => {
    const writes: string[] = [];
    await render({ initial: "", write: async (value) => void writes.push(value) });

    await set("typed");
    expect(writes).toEqual([]);

    act(() => root.unmount());
    await settle();

    expect(writes).toEqual(["typed"]);
  });

  it("adopts a stored value that arrives from outside while idle", async () => {
    const writes: string[] = [];
    const write = async (value: string): Promise<void> => void writes.push(value);
    await render({ initial: "", stored: "", write });

    await render({ initial: "", stored: "loaded", write });

    expect(binding().value).toBe("loaded");
    expect(binding().status).toBe("idle");
    expect(writes).toEqual([]);
  });

  it("keeps a draft in flight when the stored value changes underneath it", async () => {
    const writes: string[] = [];
    let release: () => void = () => {};
    const write = (value: string): Promise<void> => {
      writes.push(value);
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    await render({ initial: "saved", stored: "saved", write });

    await set("draft");
    await render({ initial: "saved", stored: "saved", write });
    expect(binding().status).toBe("pending");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    expect(writes).toEqual(["draft"]);

    await render({ initial: "saved", stored: "elsewhere", write });
    expect(binding().value).toBe("draft");
    expect(binding().status).toBe("saving");

    await act(async () => {
      release();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(binding().value).toBe("elsewhere");
    expect(binding().confirmed).toBe("elsewhere");
  });
});
