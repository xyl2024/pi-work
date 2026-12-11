"use client";

export function SmartImage({ src, alt = "", style, ...rest }: React.ImgHTMLAttributes<HTMLImageElement>) {
  // eslint-disable-next-line @next/next/no-img-element
  const image = <img src={src} alt={alt} style={style} {...rest} />;

  return (
    <span
      className="smart-image"
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 0 }}
    >
      {image}
    </span>
  );
}
