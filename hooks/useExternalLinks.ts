"use client";

import { useEffect } from "react";
import { resolveLinkAction } from "@/lib/shared/external-link";
import { browserPanelAvailable, openInBrowserPanel } from "@/lib/client/browser-panel-opener";

export function useExternalLinks(): void {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;

      const target = event.target;
      const anchor = target instanceof Element ? target.closest("a[href]") : null;
      if (!anchor) return;

      const decision = resolveLinkAction({
        href: anchor.getAttribute("href"),
        download: anchor.hasAttribute("download"),
        baseUrl: window.location.href,
        panelAvailable: browserPanelAvailable(),
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });
      if (decision.action === "default") return;

      event.preventDefault();
      if (decision.action === "external") {
        window.open(decision.url, "_blank", "noopener,noreferrer");
      } else {
        openInBrowserPanel(decision.url);
      }
    };

    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
    };
  }, []);
}
