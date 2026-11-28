export type ComparedFinding = { ruleId: string; foldKey: string };

export type Comparison = {
  baseline: boolean;
  previousFinishedAt: string | null;
  fixed: ComparedFinding[];
  fresh: ComparedFinding[];
  unchanged: number;
  notRechecked: ComparedFinding[];
};

export function compareFindings(input: {
  previous: readonly ComparedFinding[] | null;
  current: readonly ComparedFinding[];
  crawledKeys: ReadonlySet<string>;
  previousFinishedAt: string | null;
}): Comparison {
  if (input.previous === null) {
    return { baseline: true, previousFinishedAt: null, fixed: [], fresh: [], unchanged: 0, notRechecked: [] };
  }
  const currentKeys = new Set(input.current.map(identity));
  const previousKeys = new Map(input.previous.map((finding) => [identity(finding), finding]));
  const fixed: ComparedFinding[] = [];
  const notRechecked: ComparedFinding[] = [];
  let unchanged = 0;
  for (const [key, finding] of previousKeys) {
    if (currentKeys.has(key)) {
      unchanged += 1;
      continue;
    }
    if (input.crawledKeys.has(finding.foldKey)) {
      fixed.push(finding);
    } else {
      notRechecked.push(finding);
    }
  }
  const fresh = input.current.filter((finding) => !previousKeys.has(identity(finding)));
  return { baseline: false, previousFinishedAt: input.previousFinishedAt, fixed, fresh, unchanged, notRechecked };
}

export function identity(finding: ComparedFinding): string {
  return `${finding.ruleId}\n${finding.foldKey}`;
}
