export const SCHEMA_VERSION = 2;
export const CRAWLER_VERSION = "2.0.0";
export const TEXT_CAP = 60_000;
export const SUMMARY_CAP = 300;
export const JSON_CAP = 4_000;
export const LINK_CAP = 200;
export const IMAGE_CAP = 80;
export const HEADING_CAP = 80;

const SECRET_QUERY = /token|key|password|secret|session|auth|code/i;

export type CapturedLink = {
  from: string;
  to: string;
  anchor: string;
  rel: string[];
  location: "navigation" | "footer" | "main";
  internal: boolean;
  targetFoldKey: string | null;
  targetStatus: number | null;
};

export type CapturedImage = {
  pageFoldKey: string;
  src: string;
  resolvedUrl: string;
  alt: string | null;
  altState: "missing" | "empty" | "present";
  width: string | null;
  height: string | null;
  srcset: string | null;
  loading: string | null;
  format: string | null;
  bytes: number | null;
  inChrome: boolean;
};

export type FoundFact = {
  kind: "phone" | "email" | "address" | "hours" | "social" | "businessName";
  value: string;
  sourceUrl: string;
  status: "found on page";
};

export type PageCapture = {
  schemaVersion: number;
  foldKey: string;
  requestedUrl: string;
  finalUrl: string;
  status: number | null;
  contentType: string;
  bytes: number;
  elapsedMs: number;
  ttfbMs: number | null;
  encoding: string | null;
  headers: Record<string, string>;
  https: boolean;
  www: boolean;
  redirectChain: { url: string; status: number }[];
  title: string | null;
  description: string | null;
  robots: string | null;
  viewport: string | null;
  charset: string | null;
  lang: string | null;
  canonical: string | null;
  hreflang: { lang: string; href: string }[];
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  favicon: string | null;
  themeColor: string | null;
  keywords: string | null;
  prev: string | null;
  next: string | null;
  jsonLd: { types: string[]; valid: boolean; json: string }[];
  headings: { level: number; text: string }[];
  text: string;
  textBytes: number;
  textTruncated: boolean;
  wordCount: number;
  contentHash: string;
  simhash: string;
  summary: string;
  facts: FoundFact[];
  resources: {
    externalScripts: number;
    inlineScripts: number;
    externalStyles: number;
    inlineStyles: number;
    renderBlockingScripts: number;
    thirdPartyHosts: string[];
    stylesheets: string[];
    inlineStyleAttrs: number;
    inlineHandlers: number;
  };
  forms: { action: string; method: string; fields: { name: string; type: string }[] }[];
  callsToAction: string[];
  layout: {
    headerHash: string;
    navHash: string;
    footerHash: string;
    sections: string[];
    classes: string[];
    ids: string[];
    inlineStyles: boolean;
    scriptDriven: "heuristic" | "compared" | "no";
  };
  a11y: { landmarks: string[]; unlabeledFields: number; genericLinks: number; mixedContent: boolean; noindex: boolean; soft404: boolean };
  pageType: string;
  sitemap: boolean;
  lastmod: string | null;
  depth: number;
  truncatedFlags: string[];
};

export function publicUrl(input: string): string {
  try {
    const url = new URL(input);
    for (const key of [...url.searchParams.keys()]) {
      if (SECRET_QUERY.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return url.toString();
  } catch {
    return input.slice(0, 500);
  }
}

export function captureHtml(html: string, input: {
  foldKey: string;
  requestedUrl: string;
  finalUrl: string;
  status: number | null;
  contentType: string;
  bytes: number;
  elapsedMs: number;
  ttfbMs: number | null;
  encoding: string | null;
  headers: Record<string, string>;
  redirectChain: { url: string; status: number }[];
  depth: number;
  scriptDriven?: "heuristic" | "compared" | "no";
}): { page: PageCapture; links: CapturedLink[]; images: CapturedImage[] } {
  const flags: string[] = [];
  const finalUrl = publicUrl(input.finalUrl);
  const main = mainHtml(html);
  const textRaw = visibleText(main);
  const textTruncated = textRaw.length > TEXT_CAP;
  if (textTruncated) flags.push("text");
  const text = textRaw.slice(0, TEXT_CAP);
  const headings = readHeadings(html, flags);
  const links = readLinks(html, finalUrl, input.foldKey, flags);
  const images = readImages(html, finalUrl, input.foldKey, flags);
  const facts = readFacts(text, html, finalUrl);
  const page: PageCapture = {
    schemaVersion: SCHEMA_VERSION,
    foldKey: input.foldKey,
    requestedUrl: publicUrl(input.requestedUrl),
    finalUrl,
    status: input.status,
    contentType: input.contentType.slice(0, 120),
    bytes: input.bytes,
    elapsedMs: input.elapsedMs,
    ttfbMs: input.ttfbMs,
    encoding: input.encoding,
    headers: allowHeaders(input.headers),
    https: finalUrl.startsWith("https://"),
    www: (() => { try { return new URL(finalUrl).hostname.startsWith("www."); } catch { return false; } })(),
    redirectChain: input.redirectChain.map((hop) => ({ url: publicUrl(hop.url), status: hop.status })).slice(0, 8),
    title: clip(textOf(match(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ?? ""), 300),
    description: clip(meta(html, "description"), 400),
    robots: clip(meta(html, "robots"), 200),
    viewport: clip(meta(html, "viewport"), 200),
    charset: clip(attr(html.match(/<meta\b[^>]*charset=["']?([^"'\s>]+)/i)?.[0] ?? "", "charset") ?? html.match(/charset=["']?([^"'\s>]+)/i)?.[1] ?? null, 40),
    lang: clip(html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1] ?? null, 20),
    canonical: abs(attr(html.match(/<link\b[^>]*rel=["'][^"']*canonical[^"']*["'][^>]*>/i)?.[0] ?? "", "href"), finalUrl),
    hreflang: readHreflang(html, finalUrl),
    openGraph: properties(html, "og:"),
    twitter: properties(html, "twitter:"),
    favicon: abs(attr(html.match(/<link\b[^>]*rel=["'][^"']*icon[^"']*["'][^>]*>/i)?.[0] ?? "", "href"), finalUrl),
    themeColor: clip(meta(html, "theme-color"), 40),
    keywords: clip(meta(html, "keywords"), 300),
    prev: abs(attr(html.match(/<link\b[^>]*rel=["']prev["'][^>]*>/i)?.[0] ?? "", "href"), finalUrl),
    next: abs(attr(html.match(/<link\b[^>]*rel=["']next["'][^>]*>/i)?.[0] ?? "", "href"), finalUrl),
    jsonLd: readJsonLd(html, flags),
    headings,
    text,
    textBytes: text.length,
    textTruncated,
    wordCount: text.split(/\s+/).filter((word) => word.length > 0).length,
    contentHash: hash(text),
    simhash: simhash(text),
    summary: summaryOf(text, headings),
    facts,
    resources: resourcesOf(html, finalUrl),
    forms: formsOf(html, finalUrl),
    callsToAction: callsOf(html),
    layout: layoutOf(html, input.scriptDriven ?? (needsScript(html, text) ? "heuristic" : "no")),
    a11y: {
      landmarks: ["header", "nav", "main", "footer"].filter((tag) => new RegExp(`<${tag}\\b`, "i").test(html)),
      unlabeledFields: unlabeled(html),
      genericLinks: links.filter((link) => /^(click here|read more|here|learn more|more)$/i.test(link.anchor.trim())).length,
      mixedContent: finalUrl.startsWith("https://") && /src=["']http:\/\//i.test(html),
      noindex: /noindex/i.test(meta(html, "robots") ?? ""),
      soft404: (input.status === 200 || input.status === null) && /404|not found|does not exist/i.test(`${pageTitle(html)} ${text.slice(0, 240)}`) && text.split(/\s+/).length < 80,
    },
    pageType: pageType(finalUrl, pageTitle(html), headings),
    sitemap: false,
    lastmod: null,
    depth: input.depth,
    truncatedFlags: flags,
  };
  return { page, links, images };
}

export function simhash(text: string): string {
  const bits = new Array<number>(64).fill(0);
  const words = text.toLowerCase().split(/\W+/).filter((word) => word.length > 2);
  for (let index = 0; index < words.length - 2; index += 1) {
    const value = fnv(`${words[index]} ${words[index + 1]} ${words[index + 2]}`);
    for (let bit = 0; bit < 64; bit += 1) {
      bits[bit] = (bits[bit] ?? 0) + (((value >> BigInt(bit)) & 1n) === 1n ? 1 : -1);
    }
  }
  let out = "";
  for (let bit = 0; bit < 64; bit += 8) {
    let byte = 0;
    for (let offset = 0; offset < 8; offset += 1) {
      if ((bits[bit + offset] ?? 0) > 0) byte |= 1 << offset;
    }
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

export function hamming(left: string, right: string): number {
  let distance = 0;
  const size = Math.min(left.length, right.length);
  for (let index = 0; index < size; index += 2) {
    const a = Number.parseInt(left.slice(index, index + 2), 16);
    const b = Number.parseInt(right.slice(index, index + 2), 16);
    let value = a ^ b;
    while (value > 0) {
      distance += value & 1;
      value >>= 1;
    }
  }
  return distance;
}

function mainHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, " ")
    .replace(/<header\b[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, " ");
}

function visibleText(html: string): string {
  return textOf(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function readHeadings(html: string, flags: string[]): { level: number; text: string }[] {
  const headings: { level: number; text: string }[] = [];
  for (const heading of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    if (headings.length >= HEADING_CAP) {
      flags.push("headings");
      break;
    }
    headings.push({ level: Number(heading[1]), text: textOf(heading[2] ?? "").slice(0, 200) });
  }
  return headings;
}

function readLinks(html: string, pageUrl: string, foldKey: string, flags: string[]): CapturedLink[] {
  const links: CapturedLink[] = [];
  const region = (index: number): CapturedLink["location"] => {
    const headerEnd = html.search(/<\/header>/i);
    const nav = html.search(/<nav\b/i);
    const footer = html.search(/<footer\b/i);
    if (footer >= 0 && index >= footer) return "footer";
    if ((headerEnd >= 0 && index <= headerEnd) || (nav >= 0 && index >= nav && index < nav + 800)) return "navigation";
    return "main";
  };
  for (const link of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (links.length >= LINK_CAP) {
      flags.push("links");
      break;
    }
    const href = abs(link[1] ?? "", pageUrl);
    if (href === null || href.startsWith("javascript:") || href.startsWith("data:")) continue;
    let internal = false;
    try {
      internal = new URL(href).host === new URL(pageUrl).host;
    } catch {
      internal = false;
    }
    const rel = (attr(link[0], "rel") ?? "").toLowerCase().split(/\s+/).filter((item) => ["nofollow", "sponsored", "ugc"].includes(item));
    links.push({
      from: foldKey,
      to: href,
      anchor: textOf(link[2] ?? "").slice(0, 120),
      rel,
      location: region(link.index ?? 0),
      internal,
      targetFoldKey: null,
      targetStatus: null,
    });
  }
  return links;
}

function readImages(html: string, pageUrl: string, foldKey: string, flags: string[]): CapturedImage[] {
  const images: CapturedImage[] = [];
  const footerAt = html.search(/<footer\b/i);
  const headerEnd = html.search(/<\/header>/i);
  for (const image of html.matchAll(/<img\b[^>]*>/gi)) {
    if (images.length >= IMAGE_CAP) {
      flags.push("images");
      break;
    }
    const tag = image[0];
    const src = abs(attr(tag, "src"), pageUrl);
    if (src === null) continue;
    const alt = attr(tag, "alt");
    const index = image.index ?? 0;
    images.push({
      pageFoldKey: foldKey,
      src: attr(tag, "src") ?? "",
      resolvedUrl: src,
      alt,
      altState: alt === null ? "missing" : alt.trim().length === 0 ? "empty" : "present",
      width: attr(tag, "width"),
      height: attr(tag, "height"),
      srcset: clip(attr(tag, "srcset"), 300),
      loading: attr(tag, "loading"),
      format: src.split(".").pop()?.split("?")[0]?.toLowerCase() ?? null,
      bytes: null,
      inChrome: (headerEnd >= 0 && index <= headerEnd) || (footerAt >= 0 && index >= footerAt),
    });
  }
  return images;
}

function readFacts(text: string, html: string, sourceUrl: string): FoundFact[] {
  const facts: FoundFact[] = [];
  const add = (kind: FoundFact["kind"], value: string) => {
    const clean = value.trim().slice(0, 160);
    if (clean.length === 0 || facts.some((fact) => fact.kind === kind && fact.value === clean)) return;
    facts.push({ kind, value: clean, sourceUrl, status: "found on page" });
  };
  for (const email of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) add("email", email[0] ?? "");
  for (const phone of text.matchAll(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}/g)) add("phone", phone[0] ?? "");
  for (const address of text.matchAll(/\d{1,6}\s+[A-Za-z0-9.'\s]{2,40}\s(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln)\b[^.\n]{0,40}/g)) add("address", address[0] ?? "");
  for (const hours of text.matchAll(/(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[A-Za-z]{0,6}(?:\s*[-–]\s*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*)?[^.\n]{0,40}\d(?::\d{2})?\s*(?:am|pm)/gi)) add("hours", hours[0] ?? "");
  for (const social of html.matchAll(/https?:\/\/(?:www\.)?(?:facebook|instagram|linkedin|youtube|x|twitter|tiktok)\.com\/[A-Za-z0-9._/-]+/gi)) add("social", social[0] ?? "");
  const named = html.match(/"name"\s*:\s*"([^"]{2,120})"/);
  if (named?.[1]) add("businessName", named[1]);
  else if (pageTitle(html)) add("businessName", pageTitle(html).split("|")[0]?.trim() ?? "");
  return facts.slice(0, 40);
}

function readJsonLd(html: string, flags: string[]): PageCapture["jsonLd"] {
  const blocks: PageCapture["jsonLd"] = [];
  for (const block of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    if (blocks.length >= 5) {
      flags.push("jsonld");
      break;
    }
    const raw = (block[1] ?? "").trim().slice(0, JSON_CAP);
    try {
      const parsed: unknown = JSON.parse(raw);
      const types = typesOf(parsed);
      blocks.push({ types, valid: true, json: raw });
    } catch {
      blocks.push({ types: [], valid: false, json: raw.slice(0, 200) });
    }
  }
  return blocks;
}

function typesOf(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const record = value as { "@type"?: unknown };
  if (typeof record["@type"] === "string") return [record["@type"]];
  if (Array.isArray(record["@type"])) return record["@type"].filter((item): item is string => typeof item === "string").slice(0, 6);
  return [];
}

function resourcesOf(html: string, pageUrl: string): PageCapture["resources"] {
  const hosts = new Set<string>();
  let externalScripts = 0;
  let inlineScripts = 0;
  let renderBlockingScripts = 0;
  const head = html.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? "";
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const src = attr(script[0], "src");
    if (src) {
      externalScripts += 1;
      try {
        const host = new URL(src, pageUrl).host;
        if (host !== new URL(pageUrl).host) hosts.add(host);
      } catch { /* ignore bad urls */ }
      if (head.includes(script[0]) && !/defer|async/i.test(script[1] ?? "")) renderBlockingScripts += 1;
    } else if (!/application\/ld\+json/i.test(script[1] ?? "")) inlineScripts += 1;
  }
  const styleTags = [...html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)];
  const stylesheets = styleTags.flatMap((tag) => {
    const href = abs(attr(tag[0], "href"), pageUrl);
    return href === null ? [] : [href];
  });
  const externalStyles = styleTags.length;
  const inlineStyles = [...html.matchAll(/<style\b/gi)].length;
  return {
    externalScripts,
    inlineScripts,
    externalStyles,
    inlineStyles,
    renderBlockingScripts,
    thirdPartyHosts: [...hosts].slice(0, 20),
    stylesheets: stylesheets.slice(0, 12),
    inlineStyleAttrs: [...html.matchAll(/\sstyle=["']/gi)].length,
    inlineHandlers: [...html.matchAll(/\son[a-z]+=["']/gi)].length,
  };
}

function formsOf(html: string, pageUrl: string): PageCapture["forms"] {
  const forms: PageCapture["forms"] = [];
  for (const form of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    if (forms.length >= 10) break;
    const fields: { name: string; type: string }[] = [];
    for (const field of (form[2] ?? "").matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)) {
      const name = attr(field[0], "name");
      if (name === null || /password|token|secret/i.test(name)) continue;
      fields.push({ name: name.slice(0, 60), type: (attr(field[0], "type") ?? field[0].slice(1, 6)).slice(0, 20) });
    }
    forms.push({
      action: abs(attr(form[0], "action"), pageUrl) ?? "",
      method: (attr(form[0], "method") ?? "get").toLowerCase().slice(0, 10),
      fields: fields.slice(0, 20),
    });
  }
  return forms;
}

function callsOf(html: string): string[] {
  const found = new Set<string>();
  for (const node of html.matchAll(/<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)>/gi)) {
    const text = textOf(node[1] ?? "");
    if (/call|book|order|contact|get a quote|quote/i.test(text)) found.add(text.slice(0, 80));
  }
  return [...found].slice(0, 12);
}

function layoutOf(html: string, scriptDriven: PageCapture["layout"]["scriptDriven"]): PageCapture["layout"] {
  const classes = [...html.matchAll(/\sclass=["']([^"']+)["']/gi)].flatMap((item) => (item[1] ?? "").split(/\s+/)).filter((item) => item.length > 0);
  const ids = [...html.matchAll(/\sid=["']([^"']+)["']/gi)].map((item) => item[1] ?? "").filter((item) => item.length > 0);
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const sections = [...main.matchAll(/<(section|article|div)\b[^>]*class=["']([^"']*)["'][^>]*>/gi)].slice(0, 12).map((item) => `${item[1]}.${(item[2] ?? "").split(/\s+/)[0] ?? ""}`);
  return {
    headerHash: hash(structure(html.match(/<header\b[\s\S]*?<\/header>/i)?.[0] ?? "")),
    navHash: hash(structure(html.match(/<nav\b[\s\S]*?<\/nav>/i)?.[0] ?? "")),
    footerHash: hash(structure(html.match(/<footer\b[\s\S]*?<\/footer>/i)?.[0] ?? "")),
    sections,
    classes: [...new Set(classes)].slice(0, 80),
    ids: [...new Set(ids)].slice(0, 40),
    inlineStyles: /\sstyle=["']/i.test(html),
    scriptDriven,
  };
}

function structure(html: string): string {
  return [...html.matchAll(/<\/?([a-z0-9]+)/gi)].map((item) => item[1]?.toLowerCase() ?? "").join(".");
}

function pageType(url: string, title: string, headings: { level: number; text: string }[]): string {
  const path = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return url.toLowerCase(); } })();
  const blob = `${path} ${title} ${headings.map((item) => item.text).join(" ")}`.toLowerCase();
  if (path === "/" || path.endsWith("/index.html")) return "home";
  if (blob.includes("about")) return "about";
  if (blob.includes("contact")) return "contact";
  if (blob.includes("event")) return "events";
  if (blob.includes("menu") || blob.includes("list")) return "list";
  if (blob.includes("service")) return "service";
  if (blob.includes("blog") || blob.includes("article")) return "article";
  return "generic";
}

function summaryOf(text: string, headings: { text: string }[]): string {
  const sentence = text.split(/(?<=[.!?])\s/).find((part) => part.length > 40) ?? text;
  return `${headings.slice(0, 3).map((item) => item.text).join(". ")} ${sentence}`.replace(/\s+/g, " ").trim().slice(0, SUMMARY_CAP);
}

function needsScript(html: string, text: string): boolean {
  return /<script\b/i.test(html) && text.split(/\s+/).length < 40;
}

function unlabeled(html: string): number {
  let count = 0;
  for (const field of html.matchAll(/<input\b[^>]*>/gi)) {
    const id = attr(field[0], "id");
    const type = attr(field[0], "type") ?? "";
    if (type === "hidden" || type === "submit") continue;
    if (id === null || !new RegExp(`<label\\b[^>]*for=["']${id}["']`, "i").test(html)) count += 1;
  }
  return count;
}

function allowHeaders(headers: Record<string, string>): Record<string, string> {
  const allow = ["cache-control", "x-robots-tag", "last-modified", "content-language", "content-encoding"];
  const out: Record<string, string> = {};
  for (const name of allow) {
    const value = headers[name] ?? headers[name.toLowerCase()];
    if (typeof value === "string" && !/cookie|authorization/i.test(name)) out[name] = value.slice(0, 200);
  }
  return out;
}

function properties(html: string, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = attr(tag[0], "property") ?? attr(tag[0], "name");
    if (key?.toLowerCase().startsWith(prefix)) out[key.slice(0, 40)] = (attr(tag[0], "content") ?? "").slice(0, 300);
  }
  return out;
}

function readHreflang(html: string, pageUrl: string): { lang: string; href: string }[] {
  const rows: { lang: string; href: string }[] = [];
  for (const tag of html.matchAll(/<link\b[^>]*rel=["']alternate["'][^>]*>/gi)) {
    const lang = attr(tag[0], "hreflang");
    const href = abs(attr(tag[0], "href"), pageUrl);
    if (lang && href && rows.length < 20) rows.push({ lang, href });
  }
  return rows;
}

function pageTitle(html: string): string {
  return textOf(match(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ?? "");
}

function meta(html: string, name: string): string | null {
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    if ((attr(tag[0], "name") ?? "").toLowerCase() === name) return attr(tag[0], "content");
  }
  return null;
}

function match(html: string, pattern: RegExp): string | null {
  return pattern.exec(html)?.[1] ?? null;
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag);
  return found?.[1] ?? null;
}

function abs(value: string | null, pageUrl: string): string | null {
  if (value === null || value.length === 0 || value.startsWith("javascript:") || value.startsWith("data:")) return null;
  try {
    return publicUrl(new URL(value, pageUrl).toString());
  } catch {
    return null;
  }
}

function textOf(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function clip(value: string | null, max: number): string | null {
  if (value === null) return null;
  const text = value.trim();
  return text.length === 0 ? null : text.slice(0, max);
}

function hash(value: string): string {
  return fnv(value).toString(16);
}

function fnv(value: string): bigint {
  let hashValue = 0xcbf29ce484222325n;
  for (const char of value) {
    hashValue ^= BigInt(char.charCodeAt(0));
    hashValue = BigInt.asUintN(64, hashValue * 0x100000001b3n);
  }
  return hashValue;
}
