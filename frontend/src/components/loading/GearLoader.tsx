import { useEffect, useRef, useState } from "react";

/**
 * Anti-flicker loading hook:
 * Delays showing a loader until loading exceeds `delayMs` (200ms),
 * and once shown keeps it visible at least `minDurationMs` (400ms).
 */
export function useDelayedLoading(
  active: boolean,
  { delayMs = 200, minDurationMs = 400 }: { delayMs?: number; minDurationMs?: number } = {}
): boolean {
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef<number>(0);

  useEffect(() => {
    if (active) {
      const showTimer = window.setTimeout(() => {
        shownAtRef.current = Date.now();
        setVisible(true);
      }, delayMs);
      return () => window.clearTimeout(showTimer);
    }

    if (!visible) return;
    const elapsed = Date.now() - shownAtRef.current;
    const remaining = Math.max(0, minDurationMs - elapsed);
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, remaining);
    return () => window.clearTimeout(hideTimer);
  }, [active, delayMs, minDurationMs, visible]);

  return visible;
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
      pts.push(`${i === 0 && idx === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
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

const PRIMARY_GEAR = buildGearPath(6, 23, 16, 6.5);
const SECONDARY_GEAR = buildGearPath(5, 16, 10.5, 4.2);

const SIZE_PX: Record<"sm" | "md" | "lg", number> = {
  sm: 16,
  md: 48,
  lg: 96,
};

interface GearLoaderProps {
  size?: "sm" | "md" | "lg";
  label?: string;
  inline?: boolean;
}

export function GearLoader({ size = "md", label, inline = false }: GearLoaderProps) {
  const px = SIZE_PX[size];
  return (
    <span
      className={`sg-loader-wrap ${inline || size === "sm" ? "is-inline" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className={`sg-gear-box sz-${size}`}>
        <svg
          width={px}
          height={px}
          viewBox="0 0 88 80"
          fill="none"
          aria-hidden="true"
        >
          <g transform="translate(31, 40)">
            <g className="sg-gear-cw">
              <path
                d={PRIMARY_GEAR}
                fill="#0a6c5b"
                stroke="#073d35"
                strokeWidth="2"
                strokeLinejoin="round"
                fillRule="evenodd"
              />
              <circle cx="0" cy="0" r="3" fill="#d9f14d" />
            </g>
          </g>
          <g transform="translate(61, 51)">
            <g className="sg-gear-ccw">
              <path
                d={SECONDARY_GEAR}
                fill="#d9f14d"
                stroke="#073d35"
                strokeWidth="2"
                strokeLinejoin="round"
                fillRule="evenodd"
              />
              <circle cx="0" cy="0" r="2.2" fill="#073d35" />
            </g>
          </g>
        </svg>
      </span>
      {label ? (
        <span className="sg-loader-label">{label}</span>
      ) : (
        <span className="adm-sr-only">Loading</span>
      )}
    </span>
  );
}

export function AppBootLoader({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="sg-boot-overlay" role="status" aria-live="polite">
      <div className="sg-boot-brand">
        <span className="sg-boot-mark" aria-hidden="true">S</span>
        <span>ServiGo</span>
      </div>
      <GearLoader size="lg" label={label} />
    </div>
  );
}
