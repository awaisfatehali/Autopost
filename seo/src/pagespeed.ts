export type PageSpeedMetrics = {
  lcpMs: number | null;
  inpMs: number | null;
  tbtMs: number | null;
  cls: number | null;
  performance: number | null;
};

export function readPageSpeed(body: unknown): PageSpeedMetrics | null {
  if (!isRecord(body)) {
    return null;
  }
  const lighthouse = isRecord(body.lighthouseResult) ? body.lighthouseResult : null;
  const audits = lighthouse !== null && isRecord(lighthouse.audits) ? lighthouse.audits : null;
  const categories = lighthouse !== null && isRecord(lighthouse.categories) ? lighthouse.categories : null;
  const performance = categories !== null && isRecord(categories.performance) ? categories.performance : null;
  const rawScore = performance !== null && typeof performance.score === "number" && Number.isFinite(performance.score) ? performance.score : null;
  const result: PageSpeedMetrics = {
    lcpMs: auditNumber(audits, "largest-contentful-paint"),
    inpMs: auditNumber(audits, "interaction-to-next-paint"),
    tbtMs: auditNumber(audits, "total-blocking-time"),
    cls: auditNumber(audits, "cumulative-layout-shift"),
    performance: rawScore === null ? null : Math.round(rawScore <= 1 ? rawScore * 100 : rawScore),
  };
  if (result.lcpMs === null && result.inpMs === null && result.tbtMs === null && result.cls === null && result.performance === null) {
    return null;
  }
  return result;
}

function auditNumber(audits: Record<string, unknown> | null, id: string): number | null {
  if (audits === null) {
    return null;
  }
  const audit = audits[id];
  if (!isRecord(audit) || typeof audit.numericValue !== "number" || !Number.isFinite(audit.numericValue)) {
    return null;
  }
  return audit.numericValue;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
