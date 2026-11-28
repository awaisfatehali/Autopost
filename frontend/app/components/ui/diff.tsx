"use client";

import { TextField } from "./fields";

export type DiffLine = {
  kind: "add" | "del" | "ctx" | "skip";
  text: string;
  oldNo?: number;
  newNo?: number;
};

export function DiffView({
  path,
  changed,
  onChange,
  lines,
}: {
  path: string;
  changed: string;
  onChange: (value: string) => void;
  lines: DiffLine[];
}) {
  return (
    <div className="stack">
      <TextField label="Changed text" value={changed} onChange={(event) => onChange(event.target.value)} />
      <div className="diff" aria-label={`Changes in ${path}`}>
        <div className="diff-path">{path}</div>
        {lines.map((line, index) => (
          <div key={`${line.kind}-${index}`} className={`diff-line is-${line.kind}`}>
            {line.kind === "skip" ? (
              <span>{line.text}</span>
            ) : (
              <>
                <span>{line.oldNo ?? ""}</span>
                <span>{line.newNo ?? ""}</span>
                <span className="diff-mark">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}</span>
                <span>{line.kind === "add" ? changed : line.text}</span>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
