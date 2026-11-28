export const HARD_PAGE_CAP = 200;
export const USER_AGENT = "ClientSeoBot/1.0 (single-site SEO audit)";
export const RENDER_PAGE_CAP = 20;
export const PAGESPEED_PAGE_CAP = 5;

export type CrawlLimits = {
  pageCap: number;
  maxDepth: number;
  jobTimeoutMs: number;
  concurrency: number;
  delayMs: number;
  requestTimeoutMs: number;
  maxResponseBytes: number;
  maxRedirects: number;
};

export const DEFAULT_LIMITS: CrawlLimits = {
  pageCap: HARD_PAGE_CAP,
  maxDepth: 4,
  jobTimeoutMs: 10 * 60 * 1000,
  concurrency: 3,
  delayMs: 250,
  requestTimeoutMs: 10_000,
  maxResponseBytes: 1_000_000,
  maxRedirects: 5,
};

export function clampLimits(input: Partial<CrawlLimits> | null | undefined): CrawlLimits {
  const source = input ?? {};
  return {
    pageCap: clamp(source.pageCap, 1, HARD_PAGE_CAP, DEFAULT_LIMITS.pageCap),
    maxDepth: clamp(source.maxDepth, 0, 8, DEFAULT_LIMITS.maxDepth),
    jobTimeoutMs: clamp(source.jobTimeoutMs, 1_000, 15 * 60 * 1000, DEFAULT_LIMITS.jobTimeoutMs),
    concurrency: clamp(source.concurrency, 1, 5, DEFAULT_LIMITS.concurrency),
    delayMs: clamp(source.delayMs, 0, 5_000, DEFAULT_LIMITS.delayMs),
    requestTimeoutMs: clamp(source.requestTimeoutMs, 1_000, 30_000, DEFAULT_LIMITS.requestTimeoutMs),
    maxResponseBytes: clamp(source.maxResponseBytes, 16_384, 1_000_000, DEFAULT_LIMITS.maxResponseBytes),
    maxRedirects: clamp(source.maxRedirects, 0, 5, DEFAULT_LIMITS.maxRedirects),
  };
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, number));
}
