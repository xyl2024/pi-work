const BLOCKED_SCHEMES = new Set([
  "javascript",
  "data",
  "file",
  "blob",
  "about",
  "mailto",
  "tel",
  "ftp",
  "ws",
  "wss",
  "chrome",
  "vbscript",
]);

const SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export type BrowserUrlErrorKey =
  | "Enter an address"
  | "Unsupported address protocol"
  | "Invalid address"
  | "Pi Work cannot be opened here";

export type BrowserUrlResult =
  | { ok: true; url: string }
  | { ok: false; errorKey: BrowserUrlErrorKey };

export function normalizeBrowserUrl(raw: string, selfOrigin: string): BrowserUrlResult {
  const input = raw.trim();
  if (!input) return { ok: false, errorKey: "Enter an address" };

  const schemeMatch = SCHEME_PATTERN.exec(input);
  if (schemeMatch && BLOCKED_SCHEMES.has(schemeMatch[0].slice(0, -1).toLowerCase())) {
    return { ok: false, errorKey: "Unsupported address protocol" };
  }

  const hasWebScheme =
    schemeMatch !== null &&
    ["http", "https"].includes(schemeMatch[0].slice(0, -1).toLowerCase());
  const candidate = hasWebScheme ? input : `http://${input}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, errorKey: "Invalid address" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, errorKey: "Unsupported address protocol" };
  }
  if (url.origin === selfOrigin) {
    return { ok: false, errorKey: "Pi Work cannot be opened here" };
  }
  return { ok: true, url: url.toString() };
}
