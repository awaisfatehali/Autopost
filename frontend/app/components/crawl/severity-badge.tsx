import { SEVERITY, severityOf } from "./severity";

export function SeverityBadge({ severity }: { severity: string }) {
  const tone = SEVERITY[severityOf(severity)];
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tone.badge}`}>
      {tone.label}
    </span>
  );
}
