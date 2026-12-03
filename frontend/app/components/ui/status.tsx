import { Check, CircleHelp, Flag, PenLine } from "lucide-react";
import type { ReactNode } from "react";
import type { Tone } from "./types";

const marks: Record<Tone, { label: string; icon: typeof Flag }> = {
  attention: { label: "Needs attention", icon: Flag },
  improve: { label: "Improvement", icon: PenLine },
  good: { label: "Good", icon: Check },
  unknown: { label: "Unknown", icon: CircleHelp },
};

export function StatusMark({ tone, hideLabel = false }: { tone: Tone; hideLabel?: boolean }) {
  const mark = marks[tone];
  const Icon = mark.icon;
  return (
    <span className={`status is-${tone}`}>
      <Icon aria-hidden="true" size={16} />
      {hideLabel ? null : mark.label}
    </span>
  );
}

export function StatusChip({
  tone,
  children,
  mark = true,
}: {
  tone: Tone;
  children?: ReactNode;
  mark?: boolean;
}) {
  return (
    <span className={`chip is-${tone}`}>
      {mark ? <StatusMark tone={tone} hideLabel={children !== undefined && children !== null} /> : null}
      {children ?? null}
    </span>
  );
}

export function SeverityLegend() {
  const tones: Tone[] = ["attention", "improve", "good", "unknown"];
  return (
    <ul className="legend" aria-label="Condition marks">
      {tones.map((tone) => (
        <li key={tone}><StatusMark tone={tone} /></li>
      ))}
    </ul>
  );
}

export function CountBadge({ value, label }: { value: number | string; label: string }) {
  return <span className="tally" aria-label={`${value} ${label}`}>{value}</span>;
}
