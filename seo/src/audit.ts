import { foldKey, pathOf } from "./fold";
import type { Extract } from "./extract";
import type { PageSpeedMetrics } from "./pagespeed";
import { ruleCopy, type Severity } from "./registry";

export type AuditedPage = {
  requestedUrl: string;
  finalUrl: string;
  foldKey: string;
  status: number | null;
  contentType: string;
  html: boolean;
  fileKind: "page" | "file";
  depth: number;
  via: "sitemap" | "link" | "both";
  loadTimeMs: number;
  redirectChain: string[];
  redirectStatuses: number[];
  extract: Extract;
  offHost: string | null;
  beforeScript?: { wordCount: number; title: string | null; h1: string | null; links: number } | null;
  pagespeed?: PageSpeedMetrics | null;
};

export type AuditFinding = {
  ruleId: string;
  foldKey: string;
  paths: string[];
  severity: Severity;
  evidence: string;
  identityKey: string;
  fixability?: "manual" | "mechanical" | "ai_assisted";
  locator?: { element: string; attribute: string; where: string };
  current?: Record<string, string>;
};

export type SiteFiles = {
  robots: boolean;
  sitemap: boolean;
  llms: boolean;
  sitemapUrls: string[];
};

const SLOW_MS = 3_000;
const IMAGE_BYTES = 500_000;

export function auditPages(pages: readonly AuditedPage[], files: SiteFiles): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const htmlPages = pages.filter((page) => page.html && page.fileKind === "page" && page.status !== null && page.status < 400);
  const byFold = new Map<string, AuditedPage[]>();
  for (const page of htmlPages) {
    const group = byFold.get(page.foldKey) ?? [];
    group.push(page);
    byFold.set(page.foldKey, group);
  }
  for (const group of byFold.values()) {
    if (group.length > 1) {
      const page = group[0];
      if (page !== undefined) {
        findings.push(finding(page, "url.alias", `Also available at ${group.slice(1).map((item) => pathOf(item.finalUrl)).slice(0, 3).join(", ")}`));
      }
    }
  }
  const preferred = [...byFold.values()].map((group) => group[0]).filter((page): page is AuditedPage => page !== undefined);
  duplicate(preferred, (page) => norm(page.extract.title), "title.duplicate", findings);
  duplicate(preferred, (page) => norm(page.extract.description), "description.duplicate", findings);
  duplicate(preferred, (page) => norm(page.extract.headings.find((heading) => heading.level === 1)?.text ?? null), "heading.duplicate-h1", findings);
  const fetched = new Map<string, AuditedPage>();
  for (const page of pages) {
    fetched.set(page.requestedUrl, page);
    fetched.set(page.finalUrl, page);
    try {
      fetched.set(foldKey(page.finalUrl), page);
    } catch {
      continue;
    }
  }
  for (const page of preferred) {
    pageRules(page, fetched, findings);
  }
  for (const page of pages) {
    if (page.redirectChain.length >= 2) {
      findings.push(finding(page, "redirect.chain", page.redirectChain.map(pathOf).join(" -> ")));
    }
    if (page.offHost !== null) {
      findings.push(finding(page, "redirect.off-host", `Redirects to ${safeHost(page.offHost)}`));
    }
  }
  const home = preferred[0];
  if (!files.robots) {
    findings.push(siteFinding("file.robots-missing", home, "robots.txt was not found."));
  }
  if (!files.sitemap) {
    findings.push(siteFinding("file.sitemap-missing", home, "sitemap.xml was not found."));
  }
  if (!files.llms) {
    findings.push(siteFinding("file.llms-missing", home, "llms.txt was not found."));
  }
  const linked = new Set<string>();
  for (const page of htmlPages) {
    for (const link of page.extract.links) {
      try {
        linked.add(foldKey(link.href));
      } catch {
        continue;
      }
    }
  }
  for (const url of files.sitemapUrls) {
    let key = url;
    try {
      key = foldKey(url);
    } catch {
      continue;
    }
    const target = fetched.get(key);
    if (target !== undefined && target.status !== null && target.status >= 400) {
      findings.push(finding(target, "sitemap.url-broken", `HTTP ${target.status}.`));
      continue;
    }
    if (target !== undefined && target.status !== null && target.status < 400 && !linked.has(key)) {
      findings.push(finding(target, "sitemap.not-linked", "No crawled page links here."));
    }
  }
  return findings;
}

function pageRules(page: AuditedPage, fetched: Map<string, AuditedPage>, findings: AuditFinding[]): void {
  const extract = page.extract;
  const title = extract.title?.trim() ?? "";
  if (extract.title === null) {
    findings.push(finding(page, "title.missing", "No title element."));
  } else if (title.length === 0) {
    findings.push(finding(page, "title.empty", "The title element is empty."));
  } else if (title.length > 60) {
    findings.push(finding(page, "title.too-long", `${title.length} characters.`));
  } else if (title.length < 15) {
    findings.push(finding(page, "title.too-short", `${title.length} characters.`));
  }
  const description = extract.description?.trim() ?? "";
  if (extract.description === null) {
    findings.push(finding(page, "description.missing", "No meta description."));
  } else if (description.length === 0) {
    findings.push(finding(page, "description.empty", "The meta description is empty."));
  } else if (description.length > 160) {
    findings.push(finding(page, "description.too-long", `${description.length} characters.`));
  } else if (description.length < 50) {
    findings.push(finding(page, "description.too-short", `${description.length} characters.`));
  }
  const h1 = extract.headings.filter((heading) => heading.level === 1);
  if (h1.length === 0) {
    findings.push(finding(page, "heading.missing-h1", "No h1."));
  } else if (h1.length > 1) {
    findings.push(finding(page, "heading.multiple-h1", `${h1.length} h1 elements.`));
  }
  let previous = 0;
  for (const heading of extract.headings) {
    if (previous >= 1 && heading.level > previous + 1) {
      findings.push(finding(page, "heading.skipped-level", `h${previous} is followed by h${heading.level}.`));
      break;
    }
    previous = heading.level;
  }
  if (extract.canonical === null) {
    findings.push(finding(page, "canonical.missing", "No canonical link."));
  } else {
    canonicalRule(page, extract.canonical, fetched, findings);
  }
  if (extract.wordCount < 300) {
    findings.push(finding(page, "content.thin", `${extract.wordCount} words.`));
  }
  if (page.depth >= 4) {
    findings.push(finding(page, "page.deep", `Depth ${page.depth}.`));
  }
  if (httpNotEnforced(page)) {
    findings.push(finding(page, "https.not-enforced", page.finalUrl.startsWith("http://") ? "The page stays on HTTP." : "HTTP redirects with a temporary status."));
  }
  hreflangRules(page, findings);
  scriptRules(page, findings);
  speedRules(page, findings);
  if (extract.ogTitle.length === 0 && extract.ogDescription.length === 0 && extract.ogImage.length === 0) {
    findings.push(finding(page, "og.missing", "No og:title, og:description, or og:image."));
  }
  if (extract.twitterCard.length === 0) {
    findings.push(finding(page, "twitter.missing", "No twitter:card tag."));
  }
  if (extract.jsonLd.length === 0) {
    findings.push(finding(page, "structured-data.missing", "No JSON-LD."));
  }
  for (const block of extract.jsonLd) {
    if (!block.valid) {
      findings.push(finding(page, "structured-data.invalid", block.error ?? "Invalid JSON."));
      break;
    }
  }
  if (!extract.viewport) {
    findings.push(finding(page, "viewport.missing", "No viewport meta tag."));
  }
  if (extract.lang === null || extract.lang.length === 0) {
    findings.push(finding(page, "language.missing", "No html lang attribute."));
  }
  if ((extract.robots ?? "").toLowerCase().includes("noindex")) {
    findings.push(finding(page, "indexability.noindex", extract.robots ?? "noindex"));
  }
  if (page.loadTimeMs > SLOW_MS) {
    findings.push(finding(page, "performance.slow", `${page.loadTimeMs} ms.`));
  }
  let httpsPage = false;
  try {
    httpsPage = new URL(page.finalUrl).protocol === "https:";
  } catch {
    httpsPage = false;
  }
  for (const image of extract.images) {
    if (image.alt === null) {
      findings.push(finding(page, "image.alt-missing", pathOf(image.src)));
      break;
    }
  }
  for (const image of extract.images) {
    if (image.bytes !== null && image.bytes > IMAGE_BYTES) {
      findings.push(finding(page, "image.oversized", pathOf(image.src)));
      break;
    }
    if (httpsPage && image.src.startsWith("http://")) {
      findings.push(finding(page, "mixed.http-asset", pathOf(image.src)));
      break;
    }
  }
  for (const link of extract.links) {
    let key = link.href;
    try {
      key = foldKey(link.href);
    } catch {
      continue;
    }
    const target = fetched.get(link.href) ?? fetched.get(key);
    if (target === undefined || !sameHost(page.finalUrl, link.href)) {
      continue;
    }
    if (target.status !== null && target.status >= 400) {
      findings.push(finding(page, "link.broken", `${pathOf(link.href)} returned HTTP ${target.status}.`));
      break;
    }
    if (target.redirectChain.length > 0 && target.status !== null && target.status < 400) {
      findings.push(finding(page, "link.redirect", pathOf(link.href)));
      break;
    }
  }
  const generic = new Set(["click here", "read more", "learn more", "here", "more", "link"]);
  for (const link of extract.links) {
    const label = link.text.trim().toLowerCase();
    if (label.length === 0) {
      findings.push(finding(page, "link.empty-anchor", pathOf(link.href)));
      break;
    }
    if (generic.has(label)) {
      findings.push(finding(page, "link.generic-anchor", `${link.text.trim()} -> ${pathOf(link.href)}`));
      break;
    }
  }
}

function canonicalRule(page: AuditedPage, canonical: string, fetched: Map<string, AuditedPage>, findings: AuditFinding[]): void {
  let key = canonical;
  try {
    key = foldKey(canonical);
  } catch {
    findings.push(finding(page, "canonical.elsewhere", "The canonical address could not be read."));
    return;
  }
  const target = fetched.get(canonical) ?? fetched.get(key);
  if (target !== undefined && target.status !== null && target.status >= 400) {
    findings.push(finding(page, "canonical.points-to-error", `${pathOf(canonical)} returned HTTP ${target.status}.`));
    return;
  }
  if (target !== undefined && target.redirectChain.length > 0) {
    findings.push(finding(page, "canonical.points-to-redirect", pathOf(canonical)));
    return;
  }
  if (key !== page.foldKey) {
    findings.push(finding(page, "canonical.elsewhere", pathOf(canonical)));
  }
}

function hreflangRules(page: AuditedPage, findings: AuditFinding[]): void {
  const entries = page.extract.hreflang;
  if (entries.length === 0) {
    return;
  }
  const valid = /^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/i;
  for (const entry of entries) {
    if (!valid.test(entry.lang.trim())) {
      findings.push(finding(page, "hreflang.invalid-code", entry.lang));
      break;
    }
  }
  const self = entries.some((entry) => {
    try {
      return foldKey(entry.href) === page.foldKey;
    } catch {
      return false;
    }
  });
  if (!self) {
    findings.push(finding(page, "hreflang.missing-self", entries.map((entry) => pathOf(entry.href)).slice(0, 3).join(", ")));
  }
}

function scriptRules(page: AuditedPage, findings: AuditFinding[]): void {
  const before = page.beforeScript;
  if (before === null || before === undefined) {
    return;
  }
  const titleNow = page.extract.title?.trim() ?? "";
  const h1Now = page.extract.headings.find((heading) => heading.level === 1)?.text.trim() ?? "";
  const titleWas = before.title?.trim() ?? "";
  const h1Was = before.h1?.trim() ?? "";
  if ((titleWas.length === 0 && titleNow.length > 0) || (h1Was.length === 0 && h1Now.length > 0)) {
    findings.push(finding(page, "render.title-js-only", "The HTML file omits the title or the main heading."));
  }
  if (before.links === 0 && page.extract.links.length > 0) {
    findings.push(finding(page, "render.links-js-only", "Internal links appear only after JavaScript runs."));
  }
  if (before.wordCount < 50 && page.extract.wordCount >= 300) {
    findings.push(finding(page, "render.content-missing-in-html", `The HTML file has ${before.wordCount} words. After JavaScript it has ${page.extract.wordCount}.`));
  }
}

function speedRules(page: AuditedPage, findings: AuditFinding[]): void {
  const speed = page.pagespeed;
  if (speed === null || speed === undefined) {
    return;
  }
  if (speed.lcpMs !== null && speed.lcpMs > 4000) {
    findings.push(finding(page, "pagespeed.lcp-poor", `${Math.round(speed.lcpMs)} ms.`));
  }
  if (speed.inpMs !== null && speed.inpMs > 500) {
    findings.push(finding(page, "pagespeed.inp-poor", `${Math.round(speed.inpMs)} ms.`));
  }
  if (speed.inpMs === null && speed.tbtMs !== null && speed.tbtMs > 600) {
    findings.push(finding(page, "pagespeed.tbt-poor", `${Math.round(speed.tbtMs)} ms.`));
  }
  if (speed.cls !== null && speed.cls > 0.25) {
    findings.push(finding(page, "pagespeed.cls-poor", String(speed.cls)));
  }
  if (speed.performance !== null && speed.performance < 50) {
    findings.push(finding(page, "pagespeed.performance-poor", String(speed.performance)));
  }
}

function httpNotEnforced(page: AuditedPage): boolean {
  try {
    const requested = new URL(page.requestedUrl);
    const finalUrl = new URL(page.finalUrl);
    if (finalUrl.protocol === "http:") {
      return true;
    }
    return requested.protocol === "http:" && page.redirectStatuses.some((status) => status === 302 || status === 307);
  } catch {
    return false;
  }
}

function duplicate(pages: AuditedPage[], value: (page: AuditedPage) => string, ruleId: string, findings: AuditFinding[]): void {
  const groups = new Map<string, AuditedPage[]>();
  for (const page of pages) {
    const text = value(page);
    if (text.length === 0) {
      continue;
    }
    const group = groups.get(text) ?? [];
    group.push(page);
    groups.set(text, group);
  }
  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    for (const page of group) {
      findings.push(finding(page, ruleId, `Same text on ${group.filter((item) => item.foldKey !== page.foldKey).map((item) => pathOf(item.finalUrl)).slice(0, 3).join(", ")}`));
    }
  }
}

function finding(page: AuditedPage, ruleId: string, evidence: string): AuditFinding {
  const copy = ruleCopy(ruleId);
  return {
    ruleId,
    foldKey: page.foldKey,
    paths: [pathOf(page.finalUrl)],
    severity: copy?.severity ?? "improvement",
    evidence: snippet(evidence),
    identityKey: `${ruleId}\n${page.foldKey}`,
    fixability: copy?.fixability ?? "manual",
    locator: { element: "page", attribute: "", where: pathOf(page.finalUrl) },
    current: currentOf(page, ruleId),
  };
}

function currentOf(page: AuditedPage, ruleId: string): Record<string, string> {
  if (ruleId.startsWith("title.")) return { title: page.extract.title ?? "" };
  if (ruleId.startsWith("description.")) return { description: page.extract.description ?? "" };
  if (ruleId.startsWith("canonical.")) return { canonical: page.extract.canonical ?? "" };
  if (ruleId.startsWith("og.")) return { ogTitle: page.extract.ogTitle, ogDescription: page.extract.ogDescription };
  return {};
}

function siteFinding(ruleId: string, home: AuditedPage | undefined, evidence: string): AuditFinding {
  const fold = home?.foldKey ?? "site:/";
  const copy = ruleCopy(ruleId);
  return {
    ruleId,
    foldKey: `site:${ruleId}`,
    paths: home === undefined ? ["/"] : [pathOf(home.finalUrl)],
    severity: copy?.severity ?? "improvement",
    evidence: snippet(evidence),
    identityKey: `${ruleId}\nsite:${ruleId}`,
  };
  void fold;
}

function snippet(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;").slice(0, 200);
}

function norm(value: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

function sameHost(left: string, right: string): boolean {
  try {
    const a = new URL(left).hostname.replace(/^www\./, "");
    const b = new URL(right).hostname.replace(/^www\./, "");
    return a.toLowerCase() === b.toLowerCase();
  } catch {
    return false;
  }
}

function safeHost(input: string): string {
  try {
    return new URL(input).host;
  } catch {
    return "another site";
  }
}
