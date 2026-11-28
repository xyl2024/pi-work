"use client";

export function SmartImage({
  src,
  alt = "",
  style,
  ...rest
}: React.ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <span
      className="smart-image"
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 0 }}
    >
      <img src={src} alt={alt} style={style} {...rest} />
    </span>
  );
}
