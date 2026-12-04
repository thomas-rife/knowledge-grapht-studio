import type { CSSProperties, ReactNode } from "react";
import { masteryBlue } from "@/lib/graph/liquid-drops";

/**
 * Mastery meter using the graph's mastery colour scale. With a `label`, the label and
 * percentage sit above the bar; without one, the percentage sits beside it.
 */
export function MasteryBar({ value, label, ariaLabel = typeof label === "string" ? label : "Mastery" }: { value: number | null; label?: ReactNode; ariaLabel?: string }) {
  const percent = value === null ? null : Math.round(value * 100);
  const amount = <strong>{percent === null ? "No data" : `${percent}%`}</strong>;
  const track = (
    <span
      className="mastery-bar-track"
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-valuetext={percent === null ? "No mastery data" : `${percent}%`}
    >
      <span style={{ "--mastery-width": `${percent ?? 0}%`, "--mastery-color": masteryBlue(Math.max(0.3, value ?? 0)) } as CSSProperties} />
    </span>
  );
  return label ? (
    <span className="mastery-bar">
      <span className="mastery-bar-label"><span>{label}</span>{amount}</span>
      {track}
    </span>
  ) : (
    <span className="mastery-bar is-inline">{track}{amount}</span>
  );
}

export function PreviewBadge() {
  return <span className="practice-preview-badge" title="Sample values until progress tracking is connected">Preview data</span>;
}
