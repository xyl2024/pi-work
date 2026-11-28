// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { H5Providers } from "@/components/h5/H5Providers";
import { useI18n } from "@/hooks/useI18n";
import { usePendingPermissions } from "@/hooks/usePendingPermissions";
import { useContextMenu } from "@/components/ui/ContextMenu";
import { useOptionalConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Probe() {
  const { t } = useI18n();
  const toast = useToast();
  const cm = useContextMenu();
  const permissions = usePendingPermissions();
  const confirm = useOptionalConfirm();
  const ready = [Boolean(t), Boolean(toast), Boolean(cm.open), Boolean(permissions), Boolean(confirm)];
  return createElement("span", { "data-probe": ready.join("|") });
}

describe("H5 provider chain", () => {
  it("satisfies every context the shared shell components consume", async () => {
    await act(async () => {
      root.render(createElement(H5Providers, null, createElement(Probe)));
    });
    await act(async () => {});

    const probe = container.querySelector("[data-probe]");
    expect(probe).not.toBeNull();
    expect(probe?.getAttribute("data-probe")).toBe("true|true|true|true|true");
  });
});
