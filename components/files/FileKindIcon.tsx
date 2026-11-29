import type { FileKind } from "@/lib/shared/file-kind";

const GLYPHS: Record<FileKind, React.ReactNode> = {
  code: (
    <>
      <path d="M6 4.5 3 8l3 3.5" />
      <path d="M10 4.5 13 8l-3 3.5" />
    </>
  ),
  doc: (
    <>
      <path d="M4 2.5h5l3 3v8H4z" />
      <path d="M9 2.5v3h3" />
      <path d="M6 8.5h4M6 10.5h4" />
    </>
  ),
  data: (
    <>
      <rect x="2.5" y="3.5" width="11" height="9" rx="1" />
      <path d="M2.5 6.5h11M2.5 9.5h11M6 6.5v6M10 6.5v6" />
    </>
  ),
  image: (
    <>
      <rect x="2.5" y="3.5" width="11" height="9" rx="1" />
      <circle cx="5.8" cy="6.6" r="1" />
      <path d="M3 11.5 6.5 8l2.5 2.5 2-1.8 2 2.3" />
    </>
  ),
  archive: (
    <>
      <rect x="2.5" y="4.5" width="11" height="9" rx="1" />
      <path d="M2.5 7h11" />
      <path d="M7 9h2" />
    </>
  ),
  other: (
    <>
      <path d="M4 2.5h5l3 3v8H4z" />
      <path d="M9 2.5v3h3" />
    </>
  ),
};

export function FileKindIcon({
  kind,
  size = 12,
  className,
}: {
  kind: FileKind;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {GLYPHS[kind]}
    </svg>
  );
}
