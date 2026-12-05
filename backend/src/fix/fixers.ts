import { inventedClaim } from "./facts";
import { escapeHtml, insertInHead, replaceDescription, replaceTitle, setImageAlt } from "./html";

export type ProfileFacts = { businessName: string; siteUrl: string; allowedFacts: string[] };

export type PatchInput = {
  source: string;
  pageUrl: string;
  siteUrl: string;
  filePath: string;
  contentRoot?: string;
  profile: ProfileFacts;
  value?: string;
  confirmCanonical?: boolean;
};

export type PatchResult = { ok: true; text: string; warnings: string[] } | { ok: false; reason: string };

const TEXT = new Set(["title.missing", "title.empty", "title.too-long", "title.too-short", "title.duplicate", "description.missing", "description.empty", "description.too-long", "description.too-short", "description.duplicate"]);
const MECHANICAL = new Set(["twitter.missing", "og.missing", "viewport.missing", "language.missing", "canonical.missing", "canonical.elsewhere", "structured-data.missing", "heading.skipped-level", "url.alias", "file.robots-missing", "file.sitemap-missing"]);
const MODEL = new Set(["content.thin", "image.alt-missing", "file.llms-missing"]);

export function fixKind(ruleId: string): "mechanical" | "text" | "model" | "manual" {
  if (TEXT.has(ruleId)) {
    return "text";
  }
  if (MODEL.has(ruleId)) {
    return "model";
  }
  if (MECHANICAL.has(ruleId)) {
    return "mechanical";
  }
  return "manual";
}

export function newSiteFile(ruleId: string): string | null {
  if (ruleId === "file.robots-missing") {
    return "robots.txt";
  }
  if (ruleId === "file.sitemap-missing") {
    return "sitemap.xml";
  }
  if (ruleId === "file.llms-missing") {
    return "llms.txt";
  }
  return null;
}

export function buildPatch(ruleId: string, input: PatchInput): PatchResult {
  if (fixKind(ruleId) === "manual") {
    return { ok: false, reason: "This one cannot be changed from here." };
  }
  if (ruleId === "twitter.missing") {
    return withWarnings(insertInHead(input.source, `<meta name="twitter:card" content="summary">`, /<meta\b[^>]*name=["']twitter:card["']/i));
  }
  if (ruleId === "og.missing") {
    return ogTags(input);
  }
  if (ruleId === "viewport.missing") {
    return withWarnings(insertInHead(input.source, `<meta name="viewport" content="width=device-width, initial-scale=1">`, /<meta\b[^>]*name=["']viewport["']/i));
  }
  if (ruleId === "language.missing") {
    return setLang(input.source);
  }
  if (ruleId === "canonical.missing" || ruleId === "canonical.elsewhere") {
    return canonical(input, ruleId === "canonical.elsewhere");
  }
  if (ruleId === "structured-data.missing") {
    return jsonLd(input);
  }
  if (ruleId === "heading.skipped-level") {
    return closeHeadingGap(input.source);
  }
  if (ruleId === "url.alias") {
    return canonical({ ...input, confirmCanonical: true }, true);
  }
  if (ruleId === "content.thin") {
    return addParagraphs(input);
  }
  if (ruleId === "file.sitemap-missing" || ruleId === "file.robots-missing" || ruleId === "file.llms-missing") {
    const text = input.value?.trim() ?? "";
    if (text.length === 0) {
      return { ok: false, reason: "The file text was empty." };
    }
    return { ok: true, text: text.endsWith("\n") ? text : `${text}\n`, warnings: [] };
  }
  if (TEXT.has(ruleId)) {
    return textPatch(ruleId, input);
  }
  if (ruleId === "image.alt-missing") {
    const alt = input.value?.trim() ?? "";
    if (alt.length === 0) {
      return { ok: false, reason: "Type the alternative text for the image." };
    }
    const claim = inventedClaim(alt, `${input.profile.businessName} ${input.profile.siteUrl} ${input.profile.allowedFacts.join(" ")} ${input.source}`);
    if (claim !== null) {
      return { ok: false, reason: claim };
    }
    return withWarnings(setImageAlt(input.source, alt));
  }
  return { ok: false, reason: "This finding has no automatic fix." };
}

function withWarnings(result: { ok: true; text: string } | { ok: false; reason: string }): PatchResult {
  return result.ok ? { ok: true, text: result.text, warnings: [] } : result;
}

function ogTags(input: PatchInput): PatchResult {
  const title = escapeHtml(meta(input.source, "title") || input.profile.businessName);
  const description = escapeHtml(meta(input.source, "description"));
  if (title.length === 0 || description.length === 0) {
    return { ok: false, reason: "Open Graph tags need a title and description that are already on the page." };
  }
  const image = absolute(/<img\b[^>]*src=["']([^"']+)["']/i.exec(input.source)?.[1] ?? "", input.pageUrl);
  const line = input.source.includes("\r\n") ? "\r\n" : "\n";
  const tags = [
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    ...(image.length === 0 ? [] : [`<meta property="og:image" content="${escapeHtml(image)}">`]),
  ].join(line);
  const inserted = insertInHead(input.source, tags, /<meta\b[^>]*property=["']og:/i);
  if (!inserted.ok) {
    return inserted;
  }
  return { ok: true, text: inserted.text, warnings: image.length === 0 ? ["This page has no image, so og:image was left out."] : [] };
}

function setLang(source: string): PatchResult {
  if (/<html\b[^>]*\blang=/i.test(source)) {
    return { ok: false, reason: "The language attribute is already set." };
  }
  const html = /<html\b/i.exec(source);
  if (html === null || html.index === undefined) {
    return { ok: false, reason: "The file has no html element." };
  }
  const text = `${source.slice(0, html.index)}<html lang="en"${source.slice(html.index + html[0].length)}`;
  return { ok: true, text, warnings: [] };
}

function canonical(input: PatchInput, elsewhere: boolean): PatchResult {
  const preferred = crawledAddress(input.pageUrl) ?? preferredUrl(input.siteUrl, input.filePath, input.contentRoot ?? "");
  const current = /<link\b[^>]*rel=["'][^"']*canonical[^"']*["'][^>]*>/i.exec(input.source);
  const warnings: string[] = [];
  if (current !== null && !elsewhere) {
    return { ok: false, reason: "A canonical tag is already present." };
  }
  if (current !== null) {
    const href = attr(current[0], "href");
    if (href !== null && href !== preferred) {
      warnings.push("The canonical tag already points somewhere else. Confirm this only if the preferred address is the one you want indexed.");
      if (input.confirmCanonical !== true) {
        return { ok: false, reason: warnings[0] ?? "Confirm the canonical change." };
      }
    }
  }
  const tag = `<link rel="canonical" href="${escapeHtml(preferred)}">`;
  if (current !== null && current.index !== undefined) {
    return { ok: true, text: input.source.slice(0, current.index) + tag + input.source.slice(current.index + current[0].length), warnings };
  }
  const inserted = insertInHead(input.source, tag, /$^/);
  return inserted.ok ? { ok: true, text: inserted.text, warnings } : inserted;
}

function jsonLd(input: PatchInput): PatchResult {
  if (/<script\b[^>]*type=["']application\/ld\+json["']/i.test(input.source)) {
    return { ok: false, reason: "Structured data is already present." };
  }
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: input.profile.businessName, url: input.profile.siteUrl },
      { "@type": "WebSite", name: input.profile.businessName, url: input.profile.siteUrl },
    ],
  };
  const tag = `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
  return withWarnings(insertInHead(input.source, tag, /$^/));
}

function textPatch(ruleId: string, input: PatchInput): PatchResult {
  const value = input.value?.trim() ?? "";
  const limit = ruleId.startsWith("title.") ? 60 : 160;
  if (value.length === 0 || value.length > limit) {
    return { ok: false, reason: `Use 1 to ${limit} characters.` };
  }
  const result = ruleId.startsWith("title.") ? replaceTitle(input.source, value) : replaceDescription(input.source, value);
  return withWarnings(result);
}

export function closeHeadingGap(source: string): PatchResult {
  const pattern = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi;
  let previous = 0;
  let found = false;
  const text = source.replace(pattern, (whole, level: string, attrs: string, inner: string) => {
    const current = Number(level);
    if (!found && previous >= 1 && current > previous + 1) {
      found = true;
      const next = previous + 1;
      return `<h${next}${attrs}>${inner}</h${next}>`;
    }
    previous = current;
    return whole;
  });
  if (!found) {
    return { ok: false, reason: "The heading levels are already in order." };
  }
  return { ok: true, text, warnings: [] };
}

export function sitemapXml(urls: string[]): string {
  const body = [...new Set(urls)].filter((url) => /^https?:\/\//i.test(url)).map((url) => `  <url><loc>${escapeHtml(url)}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function robotsTxt(sitemapUrl: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${sitemapUrl}\n`;
}

export function llmsText(intro: string, urls: string[]): string {
  const pages = [...new Set(urls)].filter((url) => /^https?:\/\//i.test(url)).map((url) => `- ${url}`).join("\n");
  return `${intro.trim()}\n\n## Pages\n${pages}\n`;
}

export function publicSiteFile(siteUrl: string, repoName: string, fileName: string): string {
  const url = new URL(siteUrl);
  const parts = url.pathname.split("/").filter((part) => part.length > 0);
  const hasRepo = parts.some((part) => part.toLowerCase() === repoName.toLowerCase());
  const prefix = url.host.endsWith(".github.io") && repoName.length > 0 && !hasRepo ? `/${repoName}` : url.pathname.replace(/\/+$/, "");
  return `${url.origin}${prefix}/${fileName}`;
}

function addParagraphs(input: PatchInput): PatchResult {
  const parts = (input.value ?? "").split(/\n+/).map((part) => part.trim()).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return { ok: false, reason: "The model did not return any paragraphs." };
  }
  const claim = inventedClaim(parts.join(" "), `${input.profile.businessName} ${input.profile.siteUrl} ${input.profile.allowedFacts.join(" ")} ${input.source}`);
  if (claim !== null) {
    return { ok: false, reason: claim };
  }
  const nl = input.source.includes("\r\n") ? "\r\n" : "\n";
  const html = parts.map((part) => `<p>${escapeHtml(part)}</p>`).join(nl);
  const body = /<\/body>/i.exec(input.source);
  if (body === null || body.index === undefined) {
    return { ok: false, reason: "The file has no body element." };
  }
  return { ok: true, text: `${input.source.slice(0, body.index)}${html}${nl}${input.source.slice(body.index)}`, warnings: [] };
}

export function extendDescription(source: string): string | null {
  const current = meta(source, "description");
  if (current.length >= 50 && current.length <= 160) {
    return current;
  }
  const body = source
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let text = current;
  for (const sentence of body.split(/(?<=[.!?])\s+/)) {
    const piece = sentence.trim();
    if (piece.length === 0 || text.toLowerCase().includes(piece.toLowerCase())) {
      continue;
    }
    const next = text.length === 0 ? piece : `${text} ${piece}`;
    if (next.length <= 160) {
      text = next;
    } else {
      const room = 160 - (text.length === 0 ? 0 : text.length + 1);
      const clipped = clipWords(piece, room);
      if (clipped.length > 0) {
        text = text.length === 0 ? clipped : `${text} ${clipped}`;
      }
      break;
    }
    if (text.length >= 50) {
      break;
    }
  }
  if (text.length < 50 || text.length > 160) {
    return null;
  }
  return text;
}

function clipWords(value: string, room: number): string {
  if (room < 12) {
    return "";
  }
  const cut = value.slice(0, room).trim();
  const space = cut.lastIndexOf(" ");
  return space >= 12 ? cut.slice(0, space) : cut;
}

function crawledAddress(pageUrl: string): string | null {
  try {
    const url = new URL(pageUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export function preferredUrl(siteUrl: string, filePath: string, contentRoot = ""): string {
  const site = new URL(siteUrl);
  const root = contentRoot.replace(/^\/+|\/+$/g, "");
  let relative = filePath.replace(/^\/+/, "");
  if (root.length > 0 && (relative === root || relative.startsWith(`${root}/`))) {
    relative = relative.slice(root.length).replace(/^\//, "");
  }
  relative = relative.replace(/(^|\/)index\.html$/i, "$1");
  relative = relative.replace(/\.html$/i, "");
  relative = relative.replace(/\/+$/, "");
  const path = relative.length === 0 ? "/" : `/${relative}`;
  return `${site.origin}${path}`;
}

function meta(source: string, kind: "title" | "description"): string {
  if (kind === "title") {
    return /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1]?.trim() ?? "";
  }
  return attr(/<meta\b[^>]*name=["']description["'][^>]*>/i.exec(source)?.[0] ?? "", "content") ?? "";
}

function attr(tag: string, name: string): string | null {
  return new RegExp(`\\b${name}=["']([^"']*)["']`, "i").exec(tag)?.[1] ?? null;
}

function absolute(value: string, pageUrl: string): string {
  if (value.length === 0) {
    return "";
  }
  try {
    return new URL(value, pageUrl).toString();
  } catch {
    return "";
  }
}
