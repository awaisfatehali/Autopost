import type { AuditFinding } from "./audit";
import { hamming, type FoundFact, type PageCapture, CRAWLER_VERSION, SCHEMA_VERSION } from "./capture";
import { ruleCopy } from "./registry";

export const SIMILAR_DISTANCE = 8;
export const RETAIN_FULL_RUNS = 10;
export const TEXT_BUDGET = 25_000_000;

export type SiteRecord = {
  schemaVersion: number;
  robotsText: string;
  robotsLines: { kind: string; value: string }[];
  sitemapLines: string[];
  sitemaps: { url: string; count: number; lastmod: string | null }[];
  llmsText: string;
  custom404: boolean;
  unknownStatus: number | null;
  httpToHttps: string;
  wwwPolicy: string;
  slashPolicy: string;
  favicon: boolean;
  cssHosts: string[];
  cssClasses: string[];
  cssProperties: string[];
  containerWidths: string[];
  graph: { averageDepth: number; maxDepth: number; orphans: number; hubs: string[] };
  inventory: Record<string, number>;
  topics: { term: string; pages: number }[];
  imageBytes: number;
  structuredPages: number;
  socialPages: number;
  clusters: { id: string; kind: string; foldKeys: string[] }[];
  redirects: { from: string; to: string; status: number }[];
  broken: { from: string; to: string; status: number | null }[];
  facts: FoundFact[];
  health: {
    attempted: number;
    fetched: number;
    skipped: number;
    errors: Record<string, number>;
    caps: string[];
    durationMs: number;
    crawlerVersion: string;
    schemaVersion: number;
    textBytes: number;
  };
};

export function extraFindings(pages: PageCapture[], inbound: Map<string, number>, site: Pick<SiteRecord, "custom404" | "unknownStatus" | "favicon" | "httpToHttps" | "wwwPolicy">): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const push = (ruleId: string, foldKey: string, path: string, evidence: string, current: Record<string, string>, locator: AuditFinding["locator"]) => {
    const copy = ruleCopy(ruleId);
    findings.push({
      ruleId,
      foldKey,
      paths: [path],
      severity: copy?.severity ?? "improvement",
      evidence: evidence.slice(0, 180),
      identityKey: `${ruleId}\n${foldKey}`,
      fixability: copy?.fixability ?? "manual",
      locator,
      current,
    });
  };
  for (const page of pages) {
    const path = pathOf(page.finalUrl);
    if (page.sitemap && (inbound.get(page.foldKey) ?? 0) === 0 && page.depth > 0) {
      push("page.orphan", page.foldKey, path, "No other page links here.", { inbound: "0" }, { element: "page", attribute: "", where: path });
    }
    if (page.a11y.soft404) {
      push("page.soft-404", page.foldKey, path, "The address answers 200 but reads like a missing page.", { status: String(page.status ?? "") }, { element: "title", attribute: "", where: path });
    }
  }
  const seen = new Set<string>();
  for (const left of pages) {
    for (const right of pages) {
      if (left.foldKey >= right.foldKey || left.wordCount < 40 || right.wordCount < 40) continue;
      const key = `${left.foldKey}|${right.foldKey}`;
      if (seen.has(key) || hamming(left.simhash, right.simhash) > SIMILAR_DISTANCE) continue;
      seen.add(key);
      push("content.near-duplicate", left.foldKey, pathOf(left.finalUrl), `Very close to ${pathOf(right.finalUrl)}.`, { other: right.foldKey }, { element: "main", attribute: "", where: pathOf(left.finalUrl) });
    }
  }
  if (!site.custom404 || site.unknownStatus !== 404) {
    push("site.no-custom-404", "site:404", "/", "An unknown address did not return a custom 404 page.", { status: String(site.unknownStatus ?? "") }, { element: "site", attribute: "", where: "/" });
  }
  if (!site.favicon) {
    push("site.favicon-missing", "site:favicon", "/", "No favicon link was found.", {}, { element: "link", attribute: "rel", where: "head" });
  }
  if (site.httpToHttps === "inconsistent" || site.wwwPolicy === "inconsistent") {
    push("site.redirect-inconsistent", "site:redirects", "/", "HTTP or www does not settle on one address.", { http: site.httpToHttps, www: site.wwwPolicy }, { element: "site", attribute: "", where: "/" });
  }
  return findings;
}

export function imageDimensionFindings(pages: { foldKey: string; finalUrl: string; images: { resolvedUrl: string; width: string | null; height: string | null; alt: string | null }[] }[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const copy = ruleCopy("image.missing-dimensions");
  for (const page of pages) {
    for (const image of page.images) {
      if (image.width !== null && image.height !== null && image.width.length > 0 && image.height.length > 0) continue;
      findings.push({
        ruleId: "image.missing-dimensions",
        foldKey: page.foldKey,
        paths: [pathOf(page.finalUrl)],
        severity: copy?.severity ?? "improvement",
        evidence: `Image ${image.resolvedUrl.slice(0, 80)} has no width and height.`.slice(0, 180),
        identityKey: `image.missing-dimensions\n${page.foldKey}\n${image.resolvedUrl}`,
        fixability: copy?.fixability ?? "mechanical",
        locator: { element: "img", attribute: "src", where: pathOf(page.finalUrl) },
        current: { src: image.resolvedUrl.slice(0, 180), width: image.width ?? "", height: image.height ?? "" },
      });
    }
  }
  return findings;
}

export function assembleSite(input: {
  pages: PageCapture[];
  links: { from: string; to: string; internal: boolean; targetFoldKey: string | null; targetStatus: number | null }[];
  robotsText: string;
  sitemapLines: string[];
  sitemaps: { url: string; count: number; lastmod: string | null }[];
  llmsText: string;
  unknownStatus: number | null;
  unknownBody: string;
  httpToHttps: string;
  wwwPolicy: string;
  slashPolicy: string;
  cssHosts: string[];
  cssClasses: string[];
  cssProperties: string[];
  containerWidths: string[];
  durationMs: number;
  caps: string[];
  errors: Record<string, number>;
}): { site: SiteRecord; inbound: Map<string, number> } {
  const inbound = new Map<string, number>();
  for (const link of input.links) {
    if (!link.internal || link.targetFoldKey === null || link.targetFoldKey === link.from) continue;
    inbound.set(link.targetFoldKey, (inbound.get(link.targetFoldKey) ?? 0) + 1);
  }
  const depths = input.pages.map((page) => page.depth);
  const hubs = [...inbound.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key]) => key);
  const inventory: Record<string, number> = {};
  for (const page of input.pages) inventory[page.pageType] = (inventory[page.pageType] ?? 0) + 1;
  const terms = new Map<string, number>();
  for (const page of input.pages) {
    const seen = new Set(page.summary.toLowerCase().split(/\W+/).filter((word) => word.length > 4));
    for (const word of seen) terms.set(word, (terms.get(word) ?? 0) + 1);
  }
  const facts: FoundFact[] = [];
  for (const page of input.pages) {
    for (const fact of page.facts) {
      if (!facts.some((item) => item.kind === fact.kind && item.value === fact.value)) facts.push(fact);
    }
  }
  const clusters = clustersOf(input.pages);
  const custom404 = input.unknownStatus === 404 && input.unknownBody.length > 40 && /<title|<a\b|page not found/i.test(input.unknownBody);
  const site: SiteRecord = {
    schemaVersion: SCHEMA_VERSION,
    robotsText: input.robotsText.slice(0, 20_000),
    robotsLines: robotLines(input.robotsText),
    sitemapLines: input.sitemapLines.slice(0, 50),
    sitemaps: input.sitemaps.slice(0, 20),
    llmsText: input.llmsText.slice(0, 20_000),
    custom404,
    unknownStatus: input.unknownStatus,
    httpToHttps: input.httpToHttps,
    wwwPolicy: input.wwwPolicy,
    slashPolicy: input.slashPolicy,
    favicon: input.pages.some((page) => page.favicon !== null),
    cssHosts: input.cssHosts.slice(0, 20),
    cssClasses: input.cssClasses.slice(0, 200),
    cssProperties: input.cssProperties.slice(0, 80),
    containerWidths: input.containerWidths.slice(0, 20),
    graph: {
      averageDepth: depths.length === 0 ? 0 : Math.round(depths.reduce((sum, depth) => sum + depth, 0) / depths.length),
      maxDepth: depths.reduce((max, depth) => Math.max(max, depth), 0),
      orphans: input.pages.filter((page) => page.sitemap && page.depth > 0 && (inbound.get(page.foldKey) ?? 0) === 0).length,
      hubs,
    },
    inventory,
    topics: [...terms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 30).map(([term, pages]) => ({ term, pages })),
    imageBytes: 0,
    structuredPages: input.pages.filter((page) => page.jsonLd.some((block) => block.valid)).length,
    socialPages: input.pages.filter((page) => Object.keys(page.openGraph).length > 0 || Object.keys(page.twitter).length > 0).length,
    clusters,
    redirects: input.pages.filter((page) => page.redirectChain.length > 0).map((page) => ({ from: page.requestedUrl, to: page.finalUrl, status: page.redirectChain[0]?.status ?? 0 })),
    broken: input.links.filter((link) => link.targetStatus !== null && link.targetStatus >= 400).slice(0, 100).map((link) => ({ from: link.from, to: link.to, status: link.targetStatus })),
    facts: facts.slice(0, 80),
    health: {
      attempted: input.pages.length,
      fetched: input.pages.filter((page) => page.status !== null && page.status < 400).length,
      skipped: input.pages.filter((page) => page.status === null || page.status >= 400).length,
      errors: input.errors,
      caps: input.caps,
      durationMs: input.durationMs,
      crawlerVersion: CRAWLER_VERSION,
      schemaVersion: SCHEMA_VERSION,
      textBytes: input.pages.reduce((sum, page) => sum + (page.textBytes || page.text.length), 0),
    },
  };
  return { site, inbound };
}

export function clustersOf(pages: PageCapture[]): SiteRecord["clusters"] {
  const groups: SiteRecord["clusters"] = [];
  const add = (kind: string, keyOf: (page: PageCapture) => string) => {
    const buckets = new Map<string, string[]>();
    for (const page of pages) {
      const key = keyOf(page).trim().toLowerCase();
      if (key.length < 8) continue;
      const list = buckets.get(key) ?? [];
      if (!list.includes(page.foldKey)) list.push(page.foldKey);
      buckets.set(key, list);
    }
    for (const [key, foldKeys] of buckets) {
      if (foldKeys.length > 1) groups.push({ id: `${kind}:${key.slice(0, 40)}`, kind, foldKeys });
    }
  };
  add("title", (page) => page.title ?? "");
  add("description", (page) => page.description ?? "");
  add("h1", (page) => page.headings.find((heading) => heading.level === 1)?.text ?? "");
  const used = new Set<string>();
  for (const left of pages) {
    const members = pages.filter((right) => right.foldKey !== left.foldKey && !used.has(right.foldKey) && left.wordCount >= 40 && hamming(left.simhash, right.simhash) <= SIMILAR_DISTANCE).map((page) => page.foldKey);
    if (members.length > 0) {
      used.add(left.foldKey);
      groups.push({ id: `content:${left.foldKey}`, kind: "content", foldKeys: [left.foldKey, ...members] });
    }
  }
  return groups.slice(0, 40);
}

export function keywordsAcross(pages: { foldKey: string; text: string }[]): Map<string, string[]> {
  const docs = pages.map((page) => ({ foldKey: page.foldKey, terms: page.text.toLowerCase().split(/\W+/).filter((word) => word.length > 3) }));
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of new Set(doc.terms)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const out = new Map<string, string[]>();
  const total = Math.max(1, docs.length);
  for (const doc of docs) {
    const tf = new Map<string, number>();
    for (const term of doc.terms) tf.set(term, (tf.get(term) ?? 0) + 1);
    const ranked = [...tf.entries()].map(([term, count]) => ({ term, score: (count / doc.terms.length) * Math.log(total / (df.get(term) ?? 1)) })).sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
    out.set(doc.foldKey, ranked.slice(0, 8).map((item) => item.term));
  }
  return out;
}

export function cssFacts(css: string): { classes: string[]; properties: string[]; widths: string[] } {
  const classes = [...css.matchAll(/\.([A-Za-z_-][\w-]*)/g)].map((item) => item[1] ?? "").filter((item) => item.length > 0);
  const properties = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((item) => item[1] ?? "");
  const widths = [...css.matchAll(/max-width\s*:\s*([^;}{]+)/g)].map((item) => (item[1] ?? "").trim());
  return { classes: [...new Set(classes)].slice(0, 200), properties: [...new Set(properties)].slice(0, 80), widths: [...new Set(widths)].slice(0, 20) };
}

function robotLines(text: string): { kind: string; value: string }[] {
  const lines: { kind: string; value: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line.includes(":")) continue;
    const kind = line.slice(0, line.indexOf(":")).trim().toLowerCase();
    const value = line.slice(line.indexOf(":") + 1).trim();
    if (["user-agent", "allow", "disallow", "sitemap"].includes(kind) && lines.length < 80) lines.push({ kind, value: value.slice(0, 200) });
  }
  return lines;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.slice(0, 120);
  }
}
