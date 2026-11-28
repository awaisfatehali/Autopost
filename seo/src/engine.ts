import { assembleSite, cssFacts, extraFindings, imageDimensionFindings, type SiteRecord } from "./assemble";
import { auditPages, type AuditedPage, type AuditFinding } from "./audit";
import { compareFindings, type Comparison } from "./compare";
import { captureHtml, publicUrl, type CapturedImage, type CapturedLink, type PageCapture } from "./capture";
import { extractHtml, needsRender, type Extract } from "./extract";
import { safeGet, safeHead, type RawResponse } from "./fetch";
import { clusterFolds, foldKey, pathOf } from "./fold";
import type { CrawlLimits } from "./limits";
import { PAGESPEED_PAGE_CAP, RENDER_PAGE_CAP } from "./limits";
import type { PageSpeedMetrics } from "./pagespeed";
import { parseRobots } from "./robots";
import { readSitemapDocument } from "./sitemap";
import { sameSiteHost } from "./policy";

export type CrawlStop = "completed" | "page_limit" | "timeout" | "cancelled" | "robots" | "failed";

export type CrawlPageRecord = AuditedPage & { discovered: "sitemap" | "link" | "both" };

export type CrawlOutput = {
  status: "completed" | "failed" | "cancelled";
  stopReason: CrawlStop;
  message: string;
  pages: CrawlPageRecord[];
  findings: AuditFinding[];
  files: { robots: boolean; sitemap: boolean; llms: boolean };
  counts: { addresses: number; pages: number; attention: number; improvements: number };
  pagespeedSkipped: boolean;
  comparison: Comparison;
  bundle: { pages: PageCapture[]; links: CapturedLink[]; images: CapturedImage[]; site: SiteRecord; renames: { from: string; to: string }[] } | null;
};

const emptyExtract = (): Extract => extractHtml("", "https://example.com/");

export async function crawlSite(input: {
  siteUrl: string;
  limits: CrawlLimits;
  ignoreRobots: boolean;
  allowLoopback: boolean;
  previous: { findings: { ruleId: string; foldKey: string }[]; finishedAt: string } | null;
  lookup?: (host: string) => Promise<readonly string[]>;
  request?: (url: URL, address: string) => Promise<RawResponse>;
  render?: (url: string, html: string) => Promise<string | null>;
  clock?: () => number;
  shouldStop?: () => boolean | Promise<boolean>;
  onProgress?: (checked: number, found: number) => void;
  onPage?: (part: { page: PageCapture; links: CapturedLink[]; images: CapturedImage[] }) => void | Promise<void>;
  pageSpeed?: (url: string) => Promise<PageSpeedMetrics | null>;
  externalHeadCap?: number;
  imageHeadCap?: number;
}): Promise<CrawlOutput> {
  const clock = input.clock ?? Date.now;
  const started = clock();
  const lookup = input.lookup ?? defaultLookup;
  const seed = new URL(input.siteUrl);
  const pages: CrawlPageRecord[] = [];
  const seen = new Set<string>();
  const queue: { url: string; depth: number; via: "sitemap" | "link" }[] = [];
  const files = { robots: false, sitemap: false, llms: false };
  const sitemapUrls: string[] = [];
  const sitemapLastmod = new Map<string, string>();
  let robotsText = "";
  let llmsText = "";
  const captures: (PageCapture | null)[] = [];
  const linkRows: CapturedLink[] = [];
  const imageRows: CapturedImage[] = [];
  let pagespeedSkipped = input.pageSpeed === undefined;
  const base = {
    seedHost: seed.hostname,
    allowLoopback: input.allowLoopback,
    maxBytes: input.limits.maxResponseBytes,
    maxRedirects: input.limits.maxRedirects,
    timeoutMs: input.limits.requestTimeoutMs,
    lookup,
    ...(input.request === undefined ? {} : { request: input.request }),
  };

  const robotsFetch = await safeGet({ ...base, url: new URL("/robots.txt", seed).toString() });
  let policy = parseRobots("");
  if (robotsFetch.ok && robotsFetch.hops.at(-1)?.status === 200) {
    files.robots = true;
    robotsText = decode(robotsFetch.hops.at(-1)?.body ?? new Uint8Array()).slice(0, 20_000);
    policy = parseRobots(robotsText);
  }
  const politeDelay = input.ignoreRobots ? input.limits.delayMs : Math.max(input.limits.delayMs, policy.crawlDelayMs ?? 0);
  if (!input.ignoreRobots && files.robots && !policy.allows(seed.pathname)) {
    return finish([], [], files, "completed", "robots", "Your robots.txt blocks crawlers, so no pages could be checked.", input, true, null);
  }
  const llms = await safeGet({ ...base, url: new URL("/llms.txt", seed).toString() });
  if (llms.ok && llms.hops.at(-1)?.status === 200) {
    files.llms = true;
    llmsText = decode(llms.hops.at(-1)?.body ?? new Uint8Array()).slice(0, 20_000);
  }
  const listed = policy.sitemaps.length > 0 ? policy.sitemaps : [new URL("/sitemap.xml", seed).toString()];
  const sitemapSeeds = listed.flatMap((value) => {
    try {
      return [new URL(value, seed).toString()];
    } catch {
      return [];
    }
  });
  await readSitemaps(sitemapSeeds, base, sitemapUrls, files, sitemapLastmod);
  const enqueue = (url: string, depth: number, via: "sitemap" | "link") => {
    let key = url;
    try {
      const exact = new URL(url);
      exact.hash = "";
      key = exact.toString();
    } catch {
      return;
    }
    if (seen.has(key) || depth > input.limits.maxDepth) {
      return;
    }
    if (!input.ignoreRobots && files.robots) {
      try {
        if (!policy.allows(new URL(url).pathname)) {
          return;
        }
      } catch {
        return;
      }
    }
    seen.add(key);
    queue.push({ url, depth, via });
  };
  enqueue(seed.toString(), 0, "link");
  for (const url of sitemapUrls) {
    enqueue(url, 0, "sitemap");
  }
  let renders = 0;
  let stop: CrawlStop = "completed";
  let hitCap = false;
  while (queue.length > 0 && !hitCap) {
    if (await input.shouldStop?.()) {
      stop = "cancelled";
      break;
    }
    if (clock() - started >= input.limits.jobTimeoutMs) {
      stop = "timeout";
      break;
    }
    if (pages.length >= input.limits.pageCap) {
      stop = "page_limit";
      break;
    }
    const batch = queue.splice(0, input.limits.concurrency);
    const fetchedBatch = await Promise.all(batch.map(async (item) => ({ item, fetched: await safeGet({ ...base, url: item.url }) })));
    for (const { item, fetched } of fetchedBatch) {
      if (!fetched.ok) {
        pages.push(failedPage(item.url, item.depth, item.via));
        captures.push(null);
        continue;
      }
      const last = fetched.hops.at(-1);
      if (last === undefined) {
        continue;
      }
      const html = !fetched.offHost && last.contentType.includes("text/html") && !last.truncated;
      let source = html ? decode(last.body) : "";
      let extract = html ? extractHtml(source, fetched.finalUrl) : emptyExtract();
      if (html) {
        for (const image of extract.images.slice(0, input.imageHeadCap ?? 40)) {
          try {
            const imageUrl = new URL(image.src);
            if (!sameSiteHost(seed.hostname, imageUrl.hostname)) {
              continue;
            }
            const shot = await safeGet({ ...base, url: image.src, method: "HEAD" });
            const shotLast = shot.ok ? shot.hops.at(-1) : undefined;
            if (shotLast !== undefined && shotLast.contentLength !== null) {
              image.bytes = shotLast.contentLength;
            }
          } catch {
            continue;
          }
        }
      }
      let beforeScript: CrawlPageRecord["beforeScript"] = null;
      if (html && input.render !== undefined && renders < RENDER_PAGE_CAP && needsRender(source, extract)) {
        const rendered = await input.render(fetched.finalUrl, source);
        renders += 1;
        if (rendered !== null && rendered.length > 0) {
          beforeScript = {
            wordCount: extract.wordCount,
            title: extract.title,
            h1: extract.headings.find((heading) => heading.level === 1)?.text ?? null,
            links: extract.links.length,
          };
          source = rendered;
          extract = extractHtml(rendered, fetched.finalUrl);
        }
      }
      const record: CrawlPageRecord = {
        requestedUrl: item.url,
        finalUrl: fetched.offHost ?? fetched.finalUrl,
        foldKey: safeFold(fetched.offHost ?? fetched.finalUrl),
        status: last.status,
        contentType: last.contentType,
        html,
        fileKind: html ? "page" : "file",
        depth: item.depth,
        via: item.via,
        discovered: item.via,
        loadTimeMs: fetched.hops.reduce((sum, hop) => sum + hop.elapsedMs, 0),
        redirectChain: fetched.hops.slice(0, -1).map((hop) => hop.url),
        redirectStatuses: fetched.hops.slice(0, -1).map((hop) => hop.status),
        extract,
        offHost: fetched.offHost,
        beforeScript,
      };
      pages.push(record);
      if (html && source.length > 0) {
        const part = captureHtml(source, {
          foldKey: record.foldKey,
          requestedUrl: record.requestedUrl,
          finalUrl: record.finalUrl,
          status: record.status,
          contentType: record.contentType,
          bytes: last.body.byteLength,
          elapsedMs: record.loadTimeMs,
          ttfbMs: last.ttfbMs,
          encoding: last.headers["content-encoding"] ?? null,
          headers: last.headers,
          redirectChain: fetched.hops.slice(0, -1).map((hop) => ({ url: hop.url, status: hop.status })),
          depth: record.depth,
          scriptDriven: record.beforeScript !== null ? "compared" : undefined,
        });
        for (const image of part.images) {
          const known = extract.images.find((item) => item.src === image.resolvedUrl || item.src === image.src);
          if (known !== undefined && known.bytes !== null) image.bytes = known.bytes;
        }
        await input.onPage?.(part);
        if (input.onPage !== undefined) part.page.text = "";
        captures.push(part.page);
        linkRows.push(...part.links);
        imageRows.push(...part.images);
      } else {
        captures.push(null);
      }
      input.onProgress?.(pages.length, seen.size);
      if (pages.length >= input.limits.pageCap) {
        stop = queue.length > 0 ? "page_limit" : stop;
        hitCap = true;
        break;
      }
      if (!html || record.offHost !== null || last.status >= 400) {
        continue;
      }
      for (const link of extract.links) {
        try {
          const next = new URL(link.href);
          if (sameSiteHost(seed.hostname, next.hostname)) {
            enqueue(next.toString(), item.depth + 1, "link");
          }
        } catch {
          continue;
        }
      }
      if (politeDelay > 0) {
        await delay(politeDelay);
      }
    }
  }
  const folded = clusterFolds(pages.map((page, index) => ({ id: String(index), url: page.finalUrl, canonical: page.extract.canonical })));
  const renames: { from: string; to: string }[] = [];
  for (const [index, page] of pages.entries()) {
    const nextKey = folded.get(String(index)) ?? page.foldKey;
    const captured = captures[index];
    if (captured !== undefined && captured !== null && captured.foldKey !== nextKey) {
      renames.push({ from: captured.foldKey, to: nextKey });
      for (const link of linkRows) {
        if (link.from === captured.foldKey) link.from = nextKey;
      }
      for (const image of imageRows) {
        if (image.pageFoldKey === captured.foldKey) image.pageFoldKey = nextKey;
      }
      captured.foldKey = nextKey;
    }
    page.foldKey = nextKey;
  }
  const bundle = await finishBundle(input, seed, base, pages, captures, linkRows, imageRows, robotsText, llmsText, sitemapUrls, sitemapLastmod, policy.sitemaps, clock() - started, renames);
  if (input.pageSpeed !== undefined) {
    const targets = pages.filter((page) => page.html && page.status !== null && page.status < 400).slice(0, PAGESPEED_PAGE_CAP);
    for (const target of targets) {
      const measured = await input.pageSpeed(target.finalUrl);
      if (measured === null) {
        pagespeedSkipped = true;
        break;
      }
      target.pagespeed = measured;
      pagespeedSkipped = false;
    }
  }
  const findings = [...findingsOf(pages, files, sitemapUrls), ...bundle.extra];
  const status = stop === "cancelled" ? "cancelled" : "completed";
  return finish(pages, findings, files, status, stop === "completed" && pages.length >= input.limits.pageCap ? "page_limit" : stop, messageFor(stop), input, pagespeedSkipped, bundle.stored);
}

function finish(
  pages: CrawlPageRecord[],
  findings: AuditFinding[],
  files: { robots: boolean; sitemap: boolean; llms: boolean },
  status: CrawlOutput["status"],
  stopReason: CrawlStop,
  message: string,
  input: { previous: { findings: { ruleId: string; foldKey: string }[]; finishedAt: string } | null },
  pagespeedSkipped: boolean,
  bundle: CrawlOutput["bundle"],
): CrawlOutput {
  const distinct = new Set(pages.filter((page) => page.html && page.fileKind === "page").map((page) => page.foldKey));
  const crawled = new Set<string>(distinct);
  for (const finding of findings) {
    if (finding.foldKey.startsWith("site:")) {
      crawled.add(finding.foldKey);
    }
  }
  const attentionPages = new Set(findings.filter((finding) => finding.severity === "attention" && distinct.has(finding.foldKey)).map((finding) => finding.foldKey));
  return {
    status,
    stopReason,
    message,
    pages,
    findings,
    files,
    pagespeedSkipped,
    counts: {
      addresses: pages.length,
      pages: distinct.size,
      attention: attentionPages.size,
      improvements: findings.filter((finding) => finding.severity === "improvement").length,
    },
    comparison: compareFindings({
      previous: input.previous?.findings ?? null,
      current: findings.map((finding) => ({ ruleId: finding.ruleId, foldKey: finding.foldKey })),
      crawledKeys: crawled,
      previousFinishedAt: input.previous?.finishedAt ?? null,
    }),
    bundle,
  };
}

function findingsOf(pages: CrawlPageRecord[], files: { robots: boolean; sitemap: boolean; llms: boolean }, sitemapUrls: string[]): AuditFinding[] {
  return auditPages(pages, { ...files, sitemapUrls });
}

async function finishBundle(
  input: { allowLoopback: boolean; limits: CrawlLimits; externalHeadCap?: number; lookup?: (host: string) => Promise<readonly string[]>; request?: (url: URL, address: string) => Promise<RawResponse> },
  seed: URL,
  base: Omit<Parameters<typeof safeGet>[0], "url">,
  pages: CrawlPageRecord[],
  captures: (PageCapture | null)[],
  linkRows: CapturedLink[],
  imageRows: CapturedImage[],
  robotsText: string,
  llmsText: string,
  sitemapUrls: string[],
  sitemapLastmod: Map<string, string>,
  sitemapLines: string[],
  durationMs: number,
  renames: { from: string; to: string }[],
): Promise<{ extra: AuditFinding[]; stored: CrawlOutput["bundle"] }> {
  const kept = captures.filter((page): page is PageCapture => page !== null);
  const folded = new Map(kept.map((page) => [safeFold(page.finalUrl), page.foldKey]));
  for (const link of linkRows) {
    if (!link.internal) continue;
    link.targetFoldKey = folded.get(safeFold(link.to)) ?? null;
    const target = kept.find((page) => page.foldKey === link.targetFoldKey);
    link.targetStatus = target?.status ?? null;
  }
  const listed = new Set(sitemapUrls.map((url) => safeFold(url)));
  for (const page of kept) {
    page.sitemap = listed.has(page.foldKey) || listed.has(safeFold(page.finalUrl));
    page.lastmod = sitemapLastmod.get(page.finalUrl) ?? sitemapLastmod.get(page.requestedUrl) ?? null;
  }
  let heads = 0;
  const headCap = input.externalHeadCap ?? 20;
  for (const link of linkRows) {
    if (link.internal || heads >= headCap) continue;
    heads += 1;
    link.targetStatus = await safeHead({
      url: link.to,
      allowLoopback: input.allowLoopback,
      timeoutMs: Math.min(1500, input.limits.requestTimeoutMs),
      lookup: input.lookup ?? (async () => []),
      ...(input.request === undefined ? {} : { request: input.request }),
    });
    if (input.limits.delayMs > 0) await delay(input.limits.delayMs);
  }
  const unknown = await probe(base, new URL(`/not-a-real-page-${durationMs.toString(36)}`, seed).toString());
  const https = seed.protocol === "https:" ? "already-https" : await redirectLabel(base, seed.toString().replace(/^http:/, "https:"));
  const wwwHost = seed.hostname.startsWith("www.") ? seed.hostname.slice(4) : `www.${seed.hostname}`;
  const wwwUrl = `${seed.protocol}//${wwwHost}${seed.port.length > 0 ? `:${seed.port}` : ""}${seed.pathname}`;
  const www = await redirectLabel(base, wwwUrl);
  const slash = seed.pathname.endsWith("/") ? "slash" : "no-slash";
  const css = await readStyles(base, kept, seed.hostname);
  const assembled = assembleSite({
    pages: kept,
    links: linkRows,
    robotsText,
    sitemapLines,
    sitemaps: [{ url: sitemapLines[0] ?? new URL("/sitemap.xml", seed).toString(), count: sitemapUrls.length, lastmod: null }],
    llmsText,
    unknownStatus: unknown.status,
    unknownBody: unknown.body,
    httpToHttps: https,
    wwwPolicy: www,
    slashPolicy: slash,
    cssHosts: css.hosts,
    cssClasses: css.classes,
    cssProperties: css.properties,
    containerWidths: css.widths,
    durationMs,
    caps: kept.flatMap((page) => page.truncatedFlags),
    errors: {},
  });
  const extra = [
    ...extraFindings(kept, assembled.inbound, assembled.site),
    ...imageDimensionFindings(kept.map((page) => ({ foldKey: page.foldKey, finalUrl: page.finalUrl, images: imageRows.filter((image) => image.pageFoldKey === page.foldKey) }))),
  ];
  return { extra, stored: { pages: kept, links: linkRows, images: imageRows, site: assembled.site, renames } };
}

async function probe(base: Omit<Parameters<typeof safeGet>[0], "url">, url: string): Promise<{ status: number | null; body: string }> {
  try {
    const fetched = await safeGet({ ...base, url, timeoutMs: Math.min(1500, base.timeoutMs) });
    if (!fetched.ok) return { status: null, body: "" };
    const last = fetched.hops.at(-1);
    return { status: last?.status ?? null, body: decode(last?.body ?? new Uint8Array()).slice(0, 500) };
  } catch {
    return { status: null, body: "" };
  }
}

async function redirectLabel(base: Omit<Parameters<typeof safeGet>[0], "url">, url: string): Promise<string> {
  const fetched = await probe(base, url);
  if (fetched.status === null) return "unchecked";
  if (fetched.status >= 300 && fetched.status < 400) return "redirects";
  if (fetched.status >= 200 && fetched.status < 300) return "inconsistent";
  return "unchecked";
}

async function readStyles(base: Omit<Parameters<typeof safeGet>[0], "url">, pages: PageCapture[], seedHost: string): Promise<{ hosts: string[]; classes: string[]; properties: string[]; widths: string[] }> {
  const hosts = new Set<string>();
  const classes: string[] = [];
  const properties: string[] = [];
  const widths: string[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const host of page.resources.thirdPartyHosts) hosts.add(host);
    for (const href of page.resources.stylesheets) {
      if (seen.size >= 6) break;
      let host = "";
      try {
        host = new URL(href).hostname;
      } catch {
        continue;
      }
      if (!sameSiteHost(seedHost, host)) {
        hosts.add(host);
        continue;
      }
      if (seen.has(href)) continue;
      seen.add(href);
      const fetched = await probe(base, href);
      if (fetched.body.length === 0) continue;
      const facts = cssFacts(fetched.body.slice(0, 100_000));
      classes.push(...facts.classes);
      properties.push(...facts.properties);
      widths.push(...facts.widths);
    }
  }
  return { hosts: [...hosts].slice(0, 20), classes: [...new Set(classes)].slice(0, 200), properties: [...new Set(properties)].slice(0, 80), widths: [...new Set(widths)].slice(0, 20) };
}

async function readSitemaps(seeds: string[], base: Omit<Parameters<typeof safeGet>[0], "url">, urls: string[], files: { sitemap: boolean }, lastmods: Map<string, string>): Promise<void> {
  const pending = seeds.slice(0, 10);
  const seen = new Set<string>();
  while (pending.length > 0 && urls.length < 1000) {
    const url = pending.shift();
    if (url === undefined || seen.has(url)) {
      continue;
    }
    seen.add(url);
    const fetched = await safeGet({ ...base, url });
    const last = fetched.ok ? fetched.hops.at(-1) : undefined;
    if (!fetched.ok || last === undefined || last.status >= 400) {
      continue;
    }
    files.sitemap = true;
    const xml = decode(last.body);
    for (const block of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
      const loc = /<loc>\s*([^<]+?)\s*<\/loc>/i.exec(block[1] ?? "")?.[1]?.trim();
      const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(block[1] ?? "")?.[1]?.trim();
      if (loc !== undefined && lastmod !== undefined) lastmods.set(loc, lastmod.slice(0, 40));
    }
    const document = readSitemapDocument(xml);
    if (document.kind === "index") {
      pending.push(...document.locs.slice(0, 10));
      continue;
    }
    for (const loc of document.locs) {
      if (urls.length < 1000) {
        urls.push(loc);
      }
    }
  }
}

function failedPage(url: string, depth: number, via: "sitemap" | "link"): CrawlPageRecord {
  return {
    requestedUrl: url,
    finalUrl: url,
    foldKey: safeFold(url),
    status: null,
    contentType: "",
    html: false,
    fileKind: "file",
    depth,
    via,
    discovered: via,
    loadTimeMs: 0,
    redirectChain: [],
    redirectStatuses: [],
    extract: emptyExtract(),
    offHost: null,
  };
}

function messageFor(stop: CrawlStop): string {
  if (stop === "robots") {
    return "Your robots.txt blocks crawlers, so no pages could be checked.";
  }
  if (stop === "timeout") {
    return "The crawl reached its time limit. The pages already checked are saved.";
  }
  if (stop === "cancelled") {
    return "The crawl was cancelled. The pages already checked are saved.";
  }
  if (stop === "page_limit") {
    return "The crawl reached the page limit. Raise the limit in Settings to check more.";
  }
  if (stop === "failed") {
    return "The crawl could not read the site. Check the site URL and try again.";
  }
  return "The crawl finished.";
}

function safeFold(input: string): string {
  try {
    return foldKey(input);
  } catch {
    return input.slice(0, 200);
  }
}

function decode(body: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(body);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function defaultLookup(host: string): Promise<readonly string[]> {
  const dns = await import("node:dns/promises");
  const records = await dns.lookup(host, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

export function addressLine(addresses: number, pages: number): string | null {
  const extra = addresses - pages;
  if (extra <= 0) {
    return null;
  }
  return `${addresses} addresses checked. ${extra} of them show the same page as another.`;
}

export function pathLabel(url: string): string {
  return pathOf(url);
}
