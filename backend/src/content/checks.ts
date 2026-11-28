import type { Claim } from "./claims";
import { MIN_BLOG_SECTIONS, MIN_BLOG_WORDS, MIN_PAGE_WORDS, wordCount, type Similarity } from "./similarity";

export type ContentCheck = { id: string; ok: boolean; blocking: boolean; message: string };

export function contentChecks(input: {
  kind: "blog" | "page";
  title: string;
  description: string;
  slug: string;
  bodyHtml: string;
  siteUrl: string;
  sources: string[];
  crawlUrls: string[];
  existingTitles: string[];
  existingSlugs: string[];
  similarity: Similarity | null;
  placeBlock: string | null;
  disclaimers: string;
}): ContentCheck[] {
  const headings = [...input.bodyHtml.matchAll(/<h([1-3])\b/gi)].map((match) => Number(match[1]));
  const h1 = headings.filter((level) => level === 1).length + 1;
  const order = headingOrder([1, ...headings]);
  const links = linkChecks(input.bodyHtml, input.sources, input.crawlUrls, input.siteUrl);
  const stats = statisticSources(input.bodyHtml, input.sources);
  const sensitive = /\b(legal|lawyer|medical|diagnosis|financial|investment|valuation|mortgage)\b/i.test(`${input.title} ${input.bodyHtml}`);
  const sections = (input.bodyHtml.match(/<h2\b/gi) ?? []).length;
  const blogThin = input.kind === "blog" && (wordCount(input.bodyHtml) < MIN_BLOG_WORDS || sections < MIN_BLOG_SECTIONS);
  const pageThin = input.kind === "page" && wordCount(input.bodyHtml) < MIN_PAGE_WORDS;
  const thin = blogThin || pageThin;
  return [
    { id: "h1", ok: h1 === 1, blocking: true, message: h1 === 1 ? "The page has one main heading." : "Use one H1." },
    { id: "headings", ok: order, blocking: true, message: order ? "Headings stay in order." : "Do not skip a heading level." },
    { id: "title", ok: input.title.length > 0 && input.title.length <= 60, blocking: true, message: "The title must be 60 characters or fewer." },
    { id: "description", ok: input.description.length > 0 && input.description.length <= 160, blocking: true, message: "The description must be 160 characters or fewer." },
    { id: "links", ok: links === null, blocking: true, message: links ?? "Internal links point at crawled pages, and external links point at research sources." },
    { id: "duplicate", ok: !input.existingTitles.some((title) => title.toLowerCase() === input.title.toLowerCase()) && !input.existingSlugs.includes(input.slug), blocking: true, message: "The title or slug is already used." },
    { id: "statistics", ok: stats, blocking: true, message: stats ? "Every statistic links to a source." : "A statistic has no source link." },
    { id: "sensitive", ok: true, blocking: false, message: sensitive ? `This reads as legal, medical, financial, or valuation advice. ${input.disclaimers.length > 0 ? input.disclaimers : "Add a disclaimer before you approve it."}` : "No sensitive-topic warning." },
    { id: "thin", ok: !thin, blocking: true, message: blogThin ? "This post needs at least 600 words and four sections that explain the topic." : pageThin ? "This page is under 300 words. Add the explanation in the HTML." : "The draft is long enough to be useful." },
    { id: "similarity", ok: input.similarity?.level !== "block" && input.placeBlock === null, blocking: true, message: input.placeBlock ?? input.similarity?.message ?? "No crawled pages to compare." },
    ...(input.sources.length === 0 ? [{ id: "sources", ok: true, blocking: false, message: "Web search did not return sources. This draft uses the client profile and the crawl." }] : []),
  ];
}

export function blocksApproval(checks: ContentCheck[], claims: Claim[], reviewed: boolean): string | null {
  if (!reviewed) {
    return "Confirm that you reviewed this content and the facts are correct.";
  }
  const open = claims.find((claim) => !claim.confirmed);
  if (open !== undefined) {
    return `Needs a source or removal: ${open.text}`;
  }
  const failed = checks.find((check) => check.blocking && !check.ok);
  return failed?.message ?? null;
}

function headingOrder(levels: number[]): boolean {
  for (let index = 1; index < levels.length; index += 1) {
    const previous = levels[index - 1] ?? 1;
    const current = levels[index] ?? 1;
    if (current > previous + 1) {
      return false;
    }
  }
  return true;
}

function linkChecks(html: string, sources: string[], crawlUrls: string[], siteUrl: string): string | null {
  const hrefs = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/gi)].map((match) => match[1] ?? "");
  const allowedExternal = new Set(sources.map(normalizeUrl));
  const allowedInternal = new Set(crawlUrls.map((url) => pathOnly(url, siteUrl)));
  for (const href of hrefs) {
    if (/^https?:\/\//i.test(href)) {
      if (!allowedExternal.has(normalizeUrl(href))) {
        return "An external link is not one of the research sources.";
      }
      continue;
    }
    if (!allowedInternal.has(pathOnly(href, siteUrl))) {
      return "An internal link does not match a crawled page.";
    }
  }
  return null;
}

function statisticSources(html: string, sources: string[]): boolean {
  const allowed = new Set(sources.map(normalizeUrl));
  const paragraphs = html.split(/<\/p>/i);
  for (const paragraph of paragraphs) {
    if (!/[$£€]\s?\d|\d+(?:\.\d+)?\s?%/.test(paragraph)) {
      continue;
    }
    const hrefs = [...paragraph.matchAll(/href="([^"]+)"/gi)].map((match) => normalizeUrl(match[1] ?? ""));
    if (!hrefs.some((href) => allowed.has(href))) {
      return false;
    }
  }
  return true;
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`.replace(/\/$/, "");
  } catch {
    return value;
  }
}

function pathOnly(value: string, base: string): string {
  try {
    return new URL(value, base).pathname.replace(/\/$/, "") || "/";
  } catch {
    return value;
  }
}
