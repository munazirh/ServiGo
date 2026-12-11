import { useState } from "react";
import { imageUrl } from "../../shared/utils/media";
import { Icon, type IconName } from "../Icons";

interface LazyImageProps {
  src?: string;
  alt: string;
  aspect?: "4-3" | "1-1" | "16-9";
  width?: number;
  height?: number;
  fallbackIcon?: IconName;
  className?: string;
}

export function LazyImage({
  src,
  alt,
  aspect = "4-3",
  width = 480,
  height = 360,
  fallbackIcon = "grid",
  className = "",
}: LazyImageProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const primarySrc = imageUrl(src, { w: width, h: height, fit: "fill" });
  const retinaSrc = imageUrl(src, { w: width * 2, h: height * 2, fit: "fill" });
  const isCloudinary =
    Boolean(primarySrc) &&
    primarySrc.includes("res.cloudinary.com") &&
    retinaSrc !== primarySrc;

  return (
    <span
      className={`sg-lazy-box ar-${aspect} ${loaded && !failed ? "is-loaded" : ""} ${className}`}
    >
      {(!src || failed) ? (
        <span className="sg-lazy-fallback" aria-label={alt}>
          <Icon name={fallbackIcon} size={22} />
          <span>No image</span>
        </span>
      ) : (
        <img
          src={primarySrc}
          srcSet={isCloudinary ? `${primarySrc} 1x, ${retinaSrc} 2x` : undefined}
          sizes="(max-width: 640px) 92vw, 360px"
          alt={alt}
          loading="lazy"
          decoding="async"
          className="sg-lazy-img"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
