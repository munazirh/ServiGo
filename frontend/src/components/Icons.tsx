import { useEffect, useRef, useState } from "react";

export type IconName =
  | "arrow"
  | "back"
  | "bell"
  | "calendar"
  | "check"
  | "chevron"
  | "clock"
  | "close"
  | "compare"
  | "grid"
  | "headset"
  | "home"
  | "location"
  | "menu"
  | "phone"
  | "plus"
  | "search"
  | "shield"
  | "star"
  | "ticket"
  | "tools"
  | "user"
  | "wallet";

const paths: Record<IconName, React.ReactNode> = {
  arrow: <path d="M5 12h14M14 7l5 5-5 5" />,
  back: <path d="m15 18-6-6 6-6" />,
  bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />,
  calendar: <path d="M6 2v4M18 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z" />,
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  compare: (
    <path d="M8 7h12m0 0-3.5-3.5M20 7l-3.5 3.5M16 17H4m0 0 3.5-3.5M4 17l3.5 3.5" />
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  headset: (
    <path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14v4h4v-6H6a2 2 0 0 0-2 2ZM20 14v4h-4v-6h2a2 2 0 0 1 2 2ZM16 20c-1 1-2 1-4 1" />
  ),
  home: <path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7" />,
  location: (
    <>
      <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  phone: (
    <path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2c-3-1.3-5.7-4-7-7l2-2-2-5Z" />
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
      <path d="m9 12 2 2 4-5" />
    </>
  ),
  star: (
    <path d="m12 2.8 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9L6.4 20l1.1-6.2L3 9.4l6.2-.9L12 2.8Z" />
  ),
  ticket: (
    <>
      <path d="M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4V7Z" />
      <path d="M13 7v2M13 12v2M13 17v-1" />
    </>
  ),
  tools: (
    <>
      <path d="m14.7 6.3 3-3a4 4 0 0 1-5 5l-7.5 7.5a2.1 2.1 0 0 0 3 3l7.5-7.5a4 4 0 0 1 5-5l-3 3-3-3Z" />
      <path d="m5 4 4 4" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  wallet: (
    <>
      <path d="M3 6h16a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2V6Zm0 0 13-3v3" />
      <path d="M16 12h5v4h-5a2 2 0 0 1 0-4Z" />
    </>
  ),
};

export function Icon({
  name,
  size = 20,
  className = "",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function StatusPill({
  children,
  tone = "green",
}: {
  children: React.ReactNode;
  tone?: "green" | "amber" | "blue" | "red";
}) {
  return (
    <span className={`status-pill ${tone}`}>
      <i />
      {children}
    </span>
  );
}

export function LazyImage({
  src,
  alt,
  className = "",
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const element = imageRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <span className={`lazy-image ${loaded ? "loaded" : ""} ${className}`}>
      <span className="image-skeleton" />
      <img
        ref={imageRef}
        src={visible ? src : undefined}
        alt={alt}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
      />
    </span>
  );
}

function buildGearPath(
  teeth: number,
  outerR: number,
  rootR: number,
  holeR: number
): string {
  const step = (Math.PI * 2) / teeth;
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const base = i * step - Math.PI / 2;
    const a0 = base + step * 0.08;
    const a1 = base + step * 0.22;
    const a2 = base + step * 0.44;
    const a3 = base + step * 0.58;
    const a4 = base + step * 0.92;
    const coords: [number, number][] = [
      [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
      [Math.cos(a1) * outerR, Math.sin(a1) * outerR],
      [Math.cos(a2) * outerR, Math.sin(a2) * outerR],
      [Math.cos(a3) * rootR, Math.sin(a3) * rootR],
      [Math.cos(a4) * rootR, Math.sin(a4) * rootR],
    ];
    coords.forEach(([x, y], idx) => {
      const cmd = i === 0 && idx === 0 ? "M" : "L";
      pts.push(`${cmd}${x.toFixed(2)},${y.toFixed(2)}`);
    });
  }
  pts.push("Z");
  if (holeR > 0) {
    pts.push(
      `M${holeR},0 A${holeR},${holeR} 0 1,0 ${-holeR},0 A${holeR},${holeR} 0 1,0 ${holeR},0 Z`
    );
  }
  return pts.join(" ");
}

const MAIN_5_GEAR = buildGearPath(5, 25, 17, 7);
const MID_5_GEAR = buildGearPath(5, 18.5, 12.5, 5);
const MINI_4_GEAR = buildGearPath(4, 13.5, 8.8, 3.6);

export function GearSpinner({ size = 86 }: { size?: number }) {
  return (
    <svg
      className="servigo-gear-svg"
      width={size}
      height={size}
      viewBox="0 0 100 92"
      fill="none"
      aria-hidden="true"
    >
      <g transform="translate(35, 48)">
        <g className="gear-spin-cw">
          <rect x="-26" y="-26" width="52" height="52" fill="rgba(0,0,0,0)" />
          <path
            d={MAIN_5_GEAR}
            fill="rgba(217, 241, 77, 0.2)"
            stroke="#d9f14d"
            strokeWidth="2.1"
            strokeLinejoin="round"
            fillRule="evenodd"
          />
          <circle cx="0" cy="0" r="12" stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" />
          <circle cx="0" cy="0" r="3" fill="#d9f14d" />
        </g>
      </g>
      <g transform="translate(72, 62)">
        <g className="gear-spin-ccw">
          <rect x="-20" y="-20" width="40" height="40" fill="rgba(0,0,0,0)" />
          <path
            d={MID_5_GEAR}
            fill="rgba(255, 255, 255, 0.22)"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinejoin="round"
            fillRule="evenodd"
          />
          <circle cx="0" cy="0" r="2.3" fill="#ffffff" />
        </g>
      </g>
      <g transform="translate(65, 24)">
        <g className="gear-spin-ccw-fast">
          <rect x="-15" y="-15" width="30" height="30" fill="rgba(0,0,0,0)" />
          <path
            d={MINI_4_GEAR}
            fill="rgba(217, 241, 77, 0.9)"
            stroke="#d9f14d"
            strokeWidth="1.4"
            strokeLinejoin="round"
            fillRule="evenodd"
          />
        </g>
      </g>
    </svg>
  );
}

export function PortalLoader({
  label = "Finding nearby experts...",
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div className={`portal-loader ${compact ? "is-compact" : ""}`} role="status" aria-live="polite">
      <div className="servigo-glass-loader">
        <GearSpinner size={84} />
        <b>{label}</b>
      </div>
    </div>
  );
}

export function ScreenLoaderOverlay({
  open,
  label = "Please wait...",
}: {
  open: boolean;
  label?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="servigo-screen-loader"
      role="status"
      aria-live="assertive"
      aria-label={label}
    >
      <div className="servigo-screen-loader-card">
        <GearSpinner size={92} />
        <b>{label}</b>
      </div>
    </div>
  );
}

export function CatalogSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="services-catalog-grid" aria-busy="true" aria-label="Loading...">
      {Array.from({ length: count }).map((_, idx) => (
        <div className="service-catalog-card is-skeleton" key={idx}>
          <div className="service-card-main">
            <div className="service-catalog-thumb skeleton-block" />
            <div className="service-catalog-info" style={{ gap: 8 }}>
              <div className="skeleton-line w-30" />
              <div className="skeleton-line w-75 lg" />
              <div className="skeleton-line w-90" />
              <div className="skeleton-line w-55" />
            </div>
          </div>
          <div className="service-card-foot">
            <div className="skeleton-line w-40" />
            <div className="skeleton-pill" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListSkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Loading...">
      {Array.from({ length: count }).map((_, idx) => (
        <div className="skeleton-row-card" key={idx}>
          <div className="skeleton-block skeleton-icon" />
          <div style={{ flex: 1, display: "grid", gap: 7 }}>
            <div className="skeleton-line w-55 lg" />
            <div className="skeleton-line w-85" />
          </div>
          <div className="skeleton-pill" />
        </div>
      ))}
    </div>
  );
}

export function InlineSpinner({ size = 16 }: { size?: number }) {
  return (
    <svg
      className="servigo-inline-spinner"
      width={size}
      height={size}
      viewBox="-28 -28 56 56"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={MAIN_5_GEAR}
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}
