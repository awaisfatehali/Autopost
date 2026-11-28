"use client";

import { useState } from "react";
import type { PunchState, Tone } from "./types";
import { StatusMark } from "./status";

export function Stamp({ animate }: { animate: boolean }) {
  return (
    <p className={animate ? "stamp is-press" : "stamp"} role="img" aria-label="Approved">
      Approved
    </p>
  );
}

export function PunchItem({
  title,
  detail,
  tone,
  state,
  onFix,
}: {
  title: string;
  detail: string;
  tone: Tone;
  state: PunchState;
  onFix?: () => void;
}) {
  const animate = state === "fixed" && Boolean(onFix);
  return (
    <li>
      <div className="punch-row">
        <button
          type="button"
          className="tick"
          disabled={state !== "open"}
          aria-pressed={state === "fixed"}
          aria-label={state === "open" ? `Mark fixed: ${title}` : state === "fixed" ? `Fixed: ${title}` : `Skipped: ${title}`}
          onClick={onFix}
        >
          {state === "fixed" ? (
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path className={animate ? "tick-path is-draw" : "tick-path"} d="M3 8.5 6.2 12 13 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          ) : state === "skipped" ? (
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 8h8" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          ) : null}
        </button>
        <div className={`punch-side is-${tone === "unknown" ? "improve" : tone}`}>
          <p className="punch-title">{title}</p>
          <p className="prose">{detail}</p>
          <StatusMark tone={tone} />
          {state === "skipped" ? <span className="caption">Skipped</span> : null}
          {state === "fixed" ? <span className="caption">Fixed</span> : null}
        </div>
      </div>
    </li>
  );
}

export function PunchList({
  items,
}: {
  items: { id: string; title: string; detail: string; tone: Tone; state: PunchState }[];
}) {
  const [rows, setRows] = useState(items);
  const [animated, setAnimated] = useState<string | null>(null);
  return (
    <ul className="punch">
      {rows.map((item) => (
        <PunchItem
          key={item.id}
          title={item.title}
          detail={item.detail}
          tone={item.state === "fixed" ? "good" : item.tone}
          state={item.state}
          onFix={item.state === "open" || animated === item.id ? () => {
            setAnimated(item.id);
            setRows((current) => current.map((row) => row.id === item.id ? { ...row, state: "fixed", tone: "good" } : row));
          } : undefined}
        />
      ))}
    </ul>
  );
}
