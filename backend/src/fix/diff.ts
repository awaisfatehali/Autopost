export type DiffLine = { kind: "add" | "del" | "ctx" | "skip"; text: string; oldNo?: number; newNo?: number };

export function lineDiff(before: string, after: string): { lines: DiffLine[]; changed: number } {
  const left = before.split(/\r?\n/);
  const right = after.split(/\r?\n/);
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let changed = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) {
      lines.push({ kind: "ctx", text: left[i] ?? "", oldNo: i + 1, newNo: j + 1 });
      i += 1;
      j += 1;
      continue;
    }
    if (j < right.length && (i >= left.length || !left.slice(i, i + 3).includes(right[j] ?? ""))) {
      lines.push({ kind: "add", text: right[j] ?? "", newNo: j + 1 });
      changed += 1;
      j += 1;
      continue;
    }
    lines.push({ kind: "del", text: left[i] ?? "", oldNo: i + 1 });
    changed += 1;
    i += 1;
  }
  return { lines: collapse(lines), changed };
}

function collapse(lines: DiffLine[]): DiffLine[] {
  const output: DiffLine[] = [];
  let context: DiffLine[] = [];
  const flush = (keep: boolean) => {
    if (keep || context.length <= 2) {
      output.push(...context);
    } else if (context.length > 0) {
      output.push({ kind: "skip", text: `${context.length} unchanged lines` });
    }
    context = [];
  };
  for (const line of lines) {
    if (line.kind === "ctx") {
      context.push(line);
      continue;
    }
    flush(false);
    output.push(line);
  }
  flush(true);
  return output;
}
