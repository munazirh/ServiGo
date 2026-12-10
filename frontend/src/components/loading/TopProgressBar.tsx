import { GearLoader, useDelayedLoading } from "./GearLoader";

export function TopProgressBar({
  active,
  label = "Updating...",
}: {
  active: boolean;
  label?: string;
}) {
  const show = useDelayedLoading(active, { delayMs: 200, minDurationMs: 400 });
  if (!show) return null;

  return (
    <>
      <div className="sg-top-progress" role="progressbar" aria-label={label}>
        <div className="sg-top-progress-bar" />
      </div>
      <div className="sg-updating-pill" aria-live="polite">
        <GearLoader size="sm" inline />
        <span>{label}</span>
      </div>
    </>
  );
}
