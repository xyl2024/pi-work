const H5_PREFIX = "/h5/";
const H5_API_PREFIX = "/api/h5/";
const SLUG = "[A-Za-z0-9_-]+";
const SLUG_PATTERN = new RegExp(`^/h5/(${SLUG})$`);
const API_PATTERN = new RegExp(`^/api/h5/(${SLUG})(?:/.*)?$`);

export function h5Path(slug: string): string {
  return `${H5_PREFIX}${slug}`;
}

export function isH5PagePath(pathname: string): boolean {
  return pathname.startsWith(H5_PREFIX);
}

export function isH5ApiPath(pathname: string): boolean {
  return pathname.startsWith(H5_API_PREFIX);
}

export function parseH5Path(pathname: string): string | null {
  const match = SLUG_PATTERN.exec(pathname);
  return match ? match[1] : null;
}

export function parseH5ApiPath(pathname: string): string | null {
  const match = API_PATTERN.exec(pathname);
  return match ? match[1] : null;
}

export function h5IframeSnippet(origin: string, slug: string): string {
  const base = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  return `<iframe src="${base}${h5Path(slug)}" width="100%" height="640" style="border:0" title="Pi Work"></iframe>`;
}
