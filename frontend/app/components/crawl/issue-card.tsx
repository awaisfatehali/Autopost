"use client";

import { ChevronDown } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { SEVERITY, severityOf } from "./severity";
import { SeverityBadge } from "./severity-badge";

function useWideScreen() {
  return useSyncExternalStore(
    (onChange) => {
      const wide = window.matchMedia("(min-width: 768px)");
      wide.addEventListener("change", onChange);
      return () => wide.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(min-width: 768px)").matches,
    () => false,
  );
}

export function IssueCard({
  title,
  severity,
  why,
  how,
  pagesLabel,
  status,
  action,
}: {
  title: string;
  severity: string;
  why: string;
  how: string;
  pagesLabel: string;
  status: ReactNode;
  action: ReactNode;
}) {
  const wide = useWideScreen();
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? wide;
  const tone = SEVERITY[severityOf(severity)];

  return (
    <article className={`min-w-0 rounded-xl border border-[var(--border)] border-l-[3px] bg-[var(--surface)] p-4 ${tone.rail}`}>
      <button
        type="button"
        className="issue-toggle"
        aria-expanded={open}
        onClick={() => setPicked(!open)}
      >
        <span className="flex min-w-0 items-center justify-between gap-2">
          <SeverityBadge severity={severity} />
          <span className="flex shrink-0 items-center gap-2">
            <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-sm text-[var(--muted)]">{pagesLabel}</span>
            <ChevronDown aria-hidden="true" size={16} className={open ? "rotate-180 transition-transform motion-reduce:transition-none" : "transition-transform motion-reduce:transition-none"} />
          </span>
        </span>
        <span className="line-clamp-2 break-words text-base font-semibold">{title}</span>
      </button>
      {open ? (
        <div className="mt-3 flex min-w-0 flex-col gap-3">
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-xs tracking-wide text-[var(--muted)] uppercase">What needs attention</span>
              <p className="m-0 break-words text-sm leading-normal text-[var(--text)]">{why}</p>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-xs tracking-wide text-[var(--muted)] uppercase">How to fix it</span>
              <p className="m-0 break-words text-sm leading-normal text-[var(--text)]">{how}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 max-[359px]:flex-col max-[359px]:items-stretch">
            <div className="min-w-0">{status}</div>
            <div className="min-w-0 max-[359px]:w-full [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_button]:min-h-11 [&_button]:max-[359px]:w-full">{action}</div>
          </div>
        </div>
      ) : null}
    </article>
  );
}
