const H5_PREFIX = "/h5/";
const SLUG_PATTERN = /^\/h5\/([A-Za-z0-9_-]+)$/;

export function h5Path(slug: string): string {
  return `${H5_PREFIX}${slug}`;
}

export function parseH5Path(pathname: string): string | null {
  const match = SLUG_PATTERN.exec(pathname);
  return match ? match[1] : null;
}

export function h5IframeSnippet(origin: string, slug: string): string {
  const base = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  return `<iframe src="${base}${h5Path(slug)}" width="100%" height="640" style="border:0" title="Pi Work"></iframe>`;
}
