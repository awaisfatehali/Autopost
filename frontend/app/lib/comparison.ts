export function comparisonSentence(run: {
  comparison: { baseline: boolean; previousFinishedAt: string | null; fixed: unknown[]; fresh: unknown[] };
}): string {
  if (run.comparison.baseline || run.comparison.previousFinishedAt === null) {
    return "This is the first crawl for this site, so there is nothing earlier to compare.";
  }
  const when = new Date(run.comparison.previousFinishedAt).toLocaleDateString();
  return `Since your last crawl on ${when}: ${run.comparison.fixed.length} fixed, ${run.comparison.fresh.length} new.`;
}
