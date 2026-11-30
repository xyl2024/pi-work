const WEB_PROTOCOLS = new Set(["http:", "https:"]);

export type LinkAction = "external" | "default";

export type LinkDecision =
  | { action: "default"; url: null }
  | { action: "external"; url: string };

export interface LinkClickInput {
  href?: string | null;
  download?: boolean;
  baseUrl: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

function resolveCrossOriginWebUrl(input: {
  href?: string | null;
  download?: boolean;
  baseUrl: string;
}): string | null {
  const href = input.href?.trim();
  if (!href || href.startsWith("#") || input.download) return null;
  let url: URL;
  let base: URL;
  try {
    url = new URL(href, input.baseUrl);
    base = new URL(input.baseUrl);
  } catch {
    return null;
  }
  if (!WEB_PROTOCOLS.has(url.protocol)) return null;
  if (url.origin === base.origin) return null;
  return url.href;
}

export function resolveLinkAction(input: LinkClickInput): LinkDecision {
  const url = resolveCrossOriginWebUrl(input);
  if (url === null) return { action: "default", url: null };
  if (input.ctrlKey || input.metaKey) return { action: "external", url };
  if (input.shiftKey || input.altKey) return { action: "default", url: null };
  return { action: "external", url };
}

export function resolveExternalHref(input: {
  href?: string | null;
  download?: boolean;
  baseUrl: string;
}): string | null {
  return resolveCrossOriginWebUrl(input);
}
