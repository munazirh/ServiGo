import { useEffect, useId, useRef, useState } from "react";
import { BrandLogo } from "../BrandLogo";

/**
 * Anti-flicker loading hook:
 * Delays showing a loader until loading exceeds `delayMs` (200ms),
 * and once shown keeps it visible at least `minDurationMs` (400ms).
 */
export function useDelayedLoading(
  active: boolean,
  { delayMs = 200, minDurationMs = 400 }: { delayMs?: number; minDurationMs?: number } = {}
): boolean {
  const [visible, setVisible] = useState(delayMs === 0 && active);
  const shownAtRef = useRef<number>(0);

  useEffect(() => {
    if (active) {
      if (delayMs === 0) {
        if (!shownAtRef.current) shownAtRef.current = Date.now();
        setVisible(true);
        return;
      }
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

/**
 * Precision 8-tooth geometric gear path centered at (0,0).
 */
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
    const a1 = base + step * 0.21;
    const a2 = base + step * 0.45;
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

const BRAND_8_GEAR = buildGearPath(8, 19.5, 14.5, 6.8);
const ACCENT_6_GEAR = buildGearPath(6, 11.2, 8.1, 3.6);

const SIZE_PX: Record<"sm" | "md" | "lg", number> = {
  sm: 16,
  md: 44,
  lg: 76,
};

const BOOT_ROTATING_STATUSES = [
  "Checking session...",
  "Waking up the server...",
  "Almost there...",
];

interface GearLoaderProps {
  size?: "sm" | "md" | "lg";
  label?: string;
  inline?: boolean;
  variant?: "inline" | "page" | "overlay";
  tone?: "auto" | "light" | "dark";
  done?: boolean;
  immediate?: boolean;
  onRetry?: () => void;
}

export function GearLoader({
  size = "md",
  label,
  inline = false,
  variant,
  tone = "auto",
  done = false,
  immediate = true,
  onRetry,
}: GearLoaderProps) {
  const uid = useId().replace(/:/g, "");
  const resolvedVariant =
    variant || (inline || size === "sm" ? "inline" : "inline");
  const px = SIZE_PX[size];
  const visible = useDelayedLoading(true, {
    delayMs: immediate || resolvedVariant === "inline" ? 0 : 200,
    minDurationMs: 400,
  });

  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (resolvedVariant !== "page" || done) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [resolvedVariant, done]);

  if (!visible) return null;

  const statusText =
    label ||
    (resolvedVariant === "page"
      ? BOOT_ROTATING_STATUSES[Math.min(Math.floor(elapsedSec / 3), BOOT_ROTATING_STATUSES.length - 1)]
      : undefined);

  const gradId = `sg-gear-grad-${uid}`;

  const mark = (
    <span className={`sg-gear-stage sz-${size} tone-${tone} ${done ? "is-done" : ""}`}>
      <svg
        width={px}
        height={px}
        viewBox="-30 -30 68 64"
        fill="none"
        aria-hidden="true"
        className="sg-gear-svg"
      >
        <defs>
          <linearGradient id={gradId} x1="-20" y1="-20" x2="20" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--sg-gear-hi, #0a6c5b)" />
            <stop offset="100%" stopColor="var(--sg-gear-lo, #073d35)" />
          </linearGradient>
        </defs>

        {/* Primary 8-tooth ServiGo gear (centered slightly left-up) */}
        <g transform="translate(-5, -2)">
          <g className={done ? "sg-gear-static" : "sg-gear-cw"}>
            <path
              d={BRAND_8_GEAR}
              fill={`url(#${gradId})`}
              stroke="var(--sg-gear-stroke, #073d35)"
              strokeWidth={size === "sm" ? "1.4" : "1.1"}
              strokeLinejoin="round"
              fillRule="evenodd"
            />
            <circle
              cx="0"
              cy="0"
              r="10.4"
              className="sg-gear-bevel"
              strokeWidth={size === "sm" ? "1.1" : "0.9"}
            />
          </g>
          {done ? (
            <path
              d="M-4.6,0.4 L-1.4,3.6 L5.2,-3.4"
              className="sg-gear-check"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <circle cx="0" cy="0" r={size === "sm" ? "2.6" : "3"} className="sg-hub-dot" />
          )}
        </g>

        {/* Interlocking counter-rotating 6-tooth lime accent gear */}
        {!done && (
          <g transform="translate(19.5, 13.5)">
            <g className="sg-gear-ccw">
              <path
                d={ACCENT_6_GEAR}
                className="sg-gear-lime"
                strokeWidth={size === "sm" ? "1.2" : "1"}
                strokeLinejoin="round"
                fillRule="evenodd"
              />
            </g>
            <circle cx="0" cy="0" r="2" className="sg-lime-hub" />
          </g>
        )}
      </svg>
    </span>
  );

  if (resolvedVariant === "page") {
    return (
      <div
        className={`sg-boot-overlay sg-loader-page tone-${tone}`}
        role="status"
        aria-live="polite"
      >
        <div className="sg-loader-card">
          {mark}
          <BrandLogo
            variant="wordmark"
            tone={tone === "dark" ? "light" : "dark"}
            size="sm"
            className="sg-loader-brand-wordmark"
          />
          {statusText && <span className="sg-loader-label">{statusText}</span>}
          {elapsedSec >= 5 && elapsedSec < 8 && (
            <span className="sg-loader-hint">Free servers take ~30s after idle.</span>
          )}
          {elapsedSec >= 8 && (
            <div className="sg-loader-timeout">
              <span className="sg-loader-hint">This is taking longer than usual.</span>
              {onRetry && (
                <button type="button" className="ui-btn ui-btn-secondary" onClick={onRetry}>
                  Retry connection
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (resolvedVariant === "overlay") {
    return (
      <div className="sg-overlay-float" role="status" aria-live="polite">
        <div className="sg-overlay-pill tone-dark">
          {mark}
          <span className="sg-overlay-pill-text">{statusText || "Working..."}</span>
        </div>
      </div>
    );
  }

  return (
    <span
      className={`sg-loader-wrap ${inline || size === "sm" ? "is-inline" : ""} tone-${tone}`}
      role="status"
      aria-live="polite"
    >
      {mark}
      {label ? (
        <span className="sg-loader-label">{label}</span>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </span>
  );
}

export function AppBootLoader({
  label,
  onRetry,
}: {
  label?: string;
  onRetry?: () => void;
}) {
  return <GearLoader size="lg" variant="page" label={label} onRetry={onRetry} immediate />;
}
