export function SpinMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="spin shrink-0 text-[var(--primary)]" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <g>
        <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite" />
        <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.25" />
        <path d="M12 2a10 10 0 0 1 10 10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function LoadingSpinner({ label, detail }: { label: string; detail?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center" role="status" aria-live="polite">
      <SpinMark />
      <p className="m-0 text-base font-semibold text-[var(--text)]">{label}</p>
      {detail ? <p className="m-0 max-w-md break-words text-sm text-[var(--muted)]">{detail}</p> : null}
    </div>
  );
}
