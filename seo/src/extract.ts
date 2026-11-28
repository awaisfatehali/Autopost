export type Heading = { level: number; text: string };
export type PageLink = { href: string; text: string };
export type PageImage = { src: string; alt: string | null; bytes: number | null };
export type JsonLd = { valid: boolean; types: string[]; error: string | null };

export type Extract = {
  title: string | null;
  description: string | null;
  headings: Heading[];
  wordCount: number;
  canonical: string | null;
  robots: string | null;
  lang: string | null;
  viewport: boolean;
  hreflang: { lang: string; href: string }[];
  links: PageLink[];
  images: PageImage[];
  jsonLd: JsonLd[];
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterCard: string;
};

const empty = (): Extract => ({
  title: null,
  description: null,
  headings: [],
  wordCount: 0,
  canonical: null,
  robots: null,
  lang: null,
  viewport: false,
  hreflang: [],
  links: [],
  images: [],
  jsonLd: [],
  ogTitle: "",
  ogDescription: "",
  ogImage: "",
  twitterCard: "",
});

export function extractHtml(html: string, pageUrl: string): Extract {
  const result = empty();
  const lang = /<html\b[^>]*\blang=["']([^"']+)["']/i.exec(html);
  result.lang = lang?.[1]?.trim() ?? null;
  result.viewport = /<meta\b[^>]*name=["']viewport["'][^>]*>/i.test(html);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  result.title = title === null ? null : textOf(title[1] ?? "");
  result.description = meta(html, "description");
  result.robots = meta(html, "robots");
  result.ogTitle = property(html, "og:title");
  result.ogDescription = property(html, "og:description");
  result.ogImage = property(html, "og:image");
  result.twitterCard = meta(html, "twitter:card") ?? "";
  const canonical = /<link\b[^>]*rel=["'][^"']*canonical[^"']*["'][^>]*>/i.exec(html);
  result.canonical = canonical === null ? null : absolute(attr(canonical[0], "href"), pageUrl);
  const headings = html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi);
  for (const heading of headings) {
    if (result.headings.length >= 40) {
      break;
    }
    result.headings.push({ level: Number(heading[1]), text: textOf(heading[2] ?? "").slice(0, 200) });
  }
  const links = html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const link of links) {
    if (result.links.length >= 100) {
      break;
    }
    const href = absolute(link[1] ?? "", pageUrl);
    if (href === null) {
      continue;
    }
    result.links.push({ href, text: textOf(link[2] ?? "").slice(0, 100) });
  }
  const images = html.matchAll(/<img\b[^>]*>/gi);
  for (const image of images) {
    if (result.images.length >= 50) {
      break;
    }
    const tag = image[0];
    const src = absolute(attr(tag, "src"), pageUrl);
    if (src === null) {
      continue;
    }
    const alt = attr(tag, "alt");
    result.images.push({ src, alt: alt === null ? null : alt, bytes: null });
  }
  const blocks = html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const block of blocks) {
    if (result.jsonLd.length >= 5) {
      break;
    }
    result.jsonLd.push(readJsonLd((block[1] ?? "").slice(0, 20_000)));
  }
  const alternates = html.matchAll(/<link\b[^>]*rel=["']alternate["'][^>]*>/gi);
  for (const alternate of alternates) {
    if (result.hreflang.length >= 20) {
      break;
    }
    const tag = alternate[0];
    const code = attr(tag, "hreflang");
    const href = absolute(attr(tag, "href"), pageUrl);
    if (code !== null && href !== null) {
      result.hreflang.push({ lang: code, href });
    }
  }
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  result.wordCount = textOf(visible).split(/\s+/).filter((word) => word.length > 0).length;
  return result;
}

export function needsRender(html: string, extract: Extract): boolean {
  const hasScript = /<script\b(?![^>]*type=["']application\/ld\+json["'])/i.test(html);
  if (!hasScript) {
    return false;
  }
  if (/<noscript\b[^>]*>[\s\S]{0,400}javascript/i.test(html)) {
    return true;
  }
  return extract.wordCount < 40;
}

function readJsonLd(raw: string): JsonLd {
  try {
    const parsed: unknown = JSON.parse(raw);
    return { valid: true, types: typesOf(parsed).slice(0, 20), error: null };
  } catch {
    return { valid: false, types: [], error: "The JSON-LD block is not valid JSON." };
  }
}

function typesOf(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(typesOf);
  }
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const record = value as Record<string, unknown>;
  const own = typeof record["@type"] === "string" ? [record["@type"]] : Array.isArray(record["@type"]) ? record["@type"].filter((item): item is string => typeof item === "string") : [];
  const graph = Array.isArray(record["@graph"]) ? record["@graph"].flatMap(typesOf) : [];
  return [...own, ...graph];
}

function meta(html: string, name: string): string | null {
  const tag = new RegExp(`<meta\\b[^>]*name=["']${name}["'][^>]*>`, "i").exec(html);
  if (tag === null) {
    return null;
  }
  return attr(tag[0], "content");
}

function property(html: string, name: string): string {
  const tag = new RegExp(`<meta\\b[^>]*property=["']${name}["'][^>]*>`, "i").exec(html);
  return tag === null ? "" : attr(tag[0], "content") ?? "";
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}=["']([^"']*)["']`, "i").exec(tag);
  return match?.[1] ?? null;
}

function absolute(value: string | null, pageUrl: string): string | null {
  if (value === null) {
    return null;
  }
  const href = value.trim();
  if (href.length === 0 || href.startsWith("#") || /^(javascript|data|mailto|tel):/i.test(href)) {
    return null;
  }
  try {
    return new URL(href, pageUrl).toString();
  } catch {
    return null;
  }
}

function textOf(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
