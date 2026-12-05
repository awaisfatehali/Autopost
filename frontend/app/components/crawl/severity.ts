export const SEVERITY = {
  attention: {
    label: "Critical",
    badge: "border-[var(--danger)] text-[var(--danger)]",
    rail: "border-l-[var(--danger)]",
  },
  improvement: {
    label: "Improvement",
    badge: "border-[var(--warning)] text-[var(--warning)]",
    rail: "border-l-[var(--warning)]",
  },
  notice: {
    label: "Notice",
    badge: "border-[var(--border)] text-[var(--muted)]",
    rail: "border-l-[var(--muted)]",
  },
} as const;

export type SeverityName = keyof typeof SEVERITY;

export function severityOf(value: string): SeverityName {
  if (value === "attention" || value === "improvement" || value === "notice") return value;
  return "notice";
}
