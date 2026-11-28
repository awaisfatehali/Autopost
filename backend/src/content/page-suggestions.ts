import type { Db } from "mongodb";

import { foldKey, pathOf } from "../../../seo/src/fold";
import { getRun } from "../crawl/site-data";
import { readProfile } from "../store";

export type PageKind = "service" | "location" | "faq" | "landing" | "about" | "other";

export type KnownPage = {
  path: string;
  title: string;
  h1: string;
  pageType: string;
  foldKey: string;
  href: string;
};

export type PageSuggestion = {
  label: string;
  pageType: PageKind;
  reason: string;
  address: string;
};

export type AddressPattern = {
  base: string;
  folder: string;
  extension: "" | ".html" | ".htm";
  trailingSlash: boolean;
};

export type SuggestionReady = {
  state: "ready";
  crawledAt: string;
  suggestions: PageSuggestion[];
  other: PageSuggestion[];
  pages: { title: string; href: string; leaf: string }[];
  pattern: AddressPattern;
};

const STOP = new Set(["and", "the", "for", "with", "our", "from"]);

const COMMON: { label: string; pageType: PageKind; segments: string[]; titles: string[] }[] = [
  { label: "About", pageType: "about", segments: ["about", "about-us", "our-story"], titles: ["about", "about us", "our story", "who we are"] },
  { label: "Contact", pageType: "other", segments: ["contact", "contact-us"], titles: ["contact", "contact us"] },
  { label: "FAQ", pageType: "faq", segments: ["faq", "faqs"], titles: ["faq", "faqs", "frequently asked questions"] },
  { label: "Services", pageType: "service", segments: ["services", "what-we-do"], titles: ["services", "what we do"] },
  { label: "Pricing or Menu", pageType: "landing", segments: ["pricing", "prices", "menu"], titles: ["pricing", "prices", "menu"] },
  { label: "Reviews or Testimonials", pageType: "landing", segments: ["reviews", "review", "testimonials", "testimonial"], titles: ["reviews", "review", "testimonials", "testimonial"] },
  { label: "Privacy policy", pageType: "other", segments: ["privacy", "privacy-policy"], titles: ["privacy", "privacy policy"] },
  { label: "Terms", pageType: "other", segments: ["terms", "terms-of-service"], titles: ["terms", "terms of service"] },
];

export function suggestPages(input: {
  services: string[];
  locations: string[];
  serviceAreas: string[];
  siteUrl: string;
  pages: KnownPage[];
}): Omit<SuggestionReady, "state" | "crawledAt"> {
  const unique = dedupe(input.pages, input.siteUrl);
  const pattern = addressPattern(unique.map((page) => page.path));
  const gaps = [
    ...missingTerms(input.services, "service", unique),
    ...missingTerms(input.locations, "location", unique),
    ...missingTerms(input.serviceAreas, "location", unique),
  ].map((item) => ({ ...item, address: publicAddress(pattern, item.label) }));
  const common = COMMON.filter((item) => !unique.some((page) => commonHit(page, item, input.siteUrl))).map((item) => ({
    label: item.label,
    pageType: item.pageType,
    reason: `No ${item.label} page was found in the latest crawl.`,
    address: publicAddress(pattern, item.segments[0] ?? item.label),
  }));
  const ranked = [...gaps, ...common].filter((item) => !addressTaken(item.address, unique, input.siteUrl));
  const suggestions = ranked.slice(0, 8);
  const chosen = new Set(suggestions.map((item) => item.label));
  return {
    suggestions,
    other: common.filter((item) => !chosen.has(item.label) && !addressTaken(item.address, unique, input.siteUrl)),
    pages: unique.map((page) => ({ title: page.title, href: page.href.length > 0 ? page.href : page.path, leaf: leafOf(input.siteUrl, page) })),
    pattern,
  };
}

export function matchCustom(
  name: string,
  pages: KnownPage[],
  suggestions: { label: string }[],
  siteUrl: string,
): { status: "exists"; title: string; href: string } | { status: "close"; label: string } | { status: "ok" } {
  const slug = slugify(name);
  const titleKey = tokens(name).join(" ");
  for (const page of dedupe(pages, siteUrl)) {
    const title = tokens(page.title).join(" ");
    if ((slug.length > 0 && slug === leafOf(siteUrl, page)) || (titleKey.length > 0 && titleKey === title)) {
      return { title: page.title.length > 0 ? page.title : page.path, href: page.href.length > 0 ? page.href : page.path, status: "exists" };
    }
  }
  const mine = tokens(name);
  for (const item of suggestions) {
    const theirs = tokens(item.label);
    if (mine.length === 0 || theirs.length === 0) continue;
    const small = mine.length <= theirs.length ? mine : theirs;
    const large = new Set(mine.length <= theirs.length ? theirs : mine);
    if (small.every((word) => large.has(word))) {
      return { status: "close", label: item.label };
    }
  }
  return { status: "ok" };
}

export function publicAddress(pattern: AddressPattern, label: string): string {
  const slug = slugify(label);
  const name = slug.length > 0 ? slug : "page";
  const leaf = pattern.extension.length > 0 ? `${name}${pattern.extension}` : pattern.trailingSlash ? `${name}/` : name;
  const parts = [pattern.base.replace(/^\//, ""), pattern.folder, leaf].filter((part) => part.length > 0);
  return `/${parts.join("/")}`.replace(/\/{2,}/g, "/");
}

export async function loadPageSuggestions(db: Db): Promise<SuggestionReady | { state: "profile_incomplete" | "no_crawl"; message: string }> {
  const profile = await readProfile(db);
  const services = profile?.services ?? [];
  if (profile === null || profile.businessName.trim().length === 0 || services.length === 0) {
    return { state: "profile_incomplete", message: "Add a business name and at least one service on the client profile." };
  }
  const run = await getRun(db, profile.targetId);
  if (run === null) {
    return { state: "no_crawl", message: "There is no completed crawl yet. Run a crawl to see which pages the site is missing." };
  }
  const rows = await db.collection<StoredPage>("crawl_pages").find(
    { runId: run.runId },
    { projection: { _id: 0, foldKey: 1, finalUrl: 1, html: 1, fileKind: 1, pageType: 1, title: 1, headings: 1, extract: 1 } },
  ).limit(200).toArray();
  const pages = rows.filter(isPage).map((row) => toKnown(row));
  const built = suggestPages({
    services,
    locations: profile.locations ?? [],
    serviceAreas: profile.serviceAreas ?? [],
    siteUrl: profile.siteUrl,
    pages,
  });
  return { state: "ready", crawledAt: run.finishedAt ?? "", ...built };
}

function missingTerms(values: string[], pageType: PageKind, pages: KnownPage[]): PageSuggestion[] {
  const seen = new Set<string>();
  const found: PageSuggestion[] = [];
  for (const value of values) {
    const label = value.trim();
    const key = tokens(label).join(" ");
    if (label.length === 0 || key.length === 0 || seen.has(key)) continue;
    seen.add(key);
    if (pages.some((page) => mentioned(page, label))) continue;
    found.push({ label, pageType, reason: `No page mentions ${label} yet.`, address: "" });
  }
  return found;
}

function mentioned(page: KnownPage, phrase: string): boolean {
  const words = tokens(phrase);
  if (words.length === 0) return false;
  const hay = new Set([...tokens(page.title), ...tokens(page.h1), ...tokens(page.path)]);
  return words.every((word) => hay.has(word));
}

function commonHit(page: KnownPage, item: (typeof COMMON)[number], siteUrl: string): boolean {
  if ((item.pageType === "about" && page.pageType === "about") || (item.label === "Contact" && page.pageType === "contact")) return true;
  const parts = leafParts(siteUrl, page);
  if (parts.some((part) => item.segments.includes(part))) return true;
  const title = tokens(page.title).join(" ");
  return item.titles.some((phrase) => title === tokens(phrase).join(" ") || title.startsWith(`${tokens(phrase).join(" ")} `));
}

function addressTaken(address: string, pages: KnownPage[], siteUrl: string): boolean {
  const last = address.split("/").filter((part) => part.length > 0).pop() ?? "";
  const leaf = last.replace(/\.html?$/i, "").toLowerCase();
  return leaf.length > 0 && pages.some((page) => leafOf(siteUrl, page) === leaf);
}

function dedupe(pages: KnownPage[], siteUrl: string): KnownPage[] {
  const byKey = new Map<string, KnownPage>();
  for (const page of pages) {
    const key = folded(siteUrl, page);
    const current = byKey.get(key);
    if (current === undefined || page.path.length < current.path.length) byKey.set(key, page);
  }
  return [...byKey.values()];
}

function addressPattern(paths: string[]): AddressPattern {
  const normal = paths.map((path) => (path.startsWith("/") ? path : `/${path}`));
  const base = siteBase(normal);
  let html = 0;
  let htm = 0;
  let bare = 0;
  let slashed = 0;
  const parents: string[] = [];
  for (const path of normal) {
    const rel = base.length > 0 && (path === base || path.startsWith(`${base}/`)) ? path.slice(base.length) || "/" : path;
    if (/\.html$/i.test(rel)) html += 1;
    else if (/\.htm$/i.test(rel)) htm += 1;
    else if (rel.endsWith("/")) slashed += 1;
    else bare += 1;
    const parts = rel.split("/").filter((part) => part.length > 0 && !/^index\.html?$/i.test(part));
    parents.push(parts.length > 1 ? parts.slice(0, -1).join("/") : "");
  }
  const extension: AddressPattern["extension"] = html > 0 && html >= htm && html >= bare ? ".html" : htm > 0 && htm >= bare ? ".htm" : "";
  const folder = parents.length > 0 && parents.every((parent) => parent === parents[0] && parent.length > 0) ? parents[0] ?? "" : "";
  return { base, folder, extension, trailingSlash: extension === "" && slashed > bare };
}

function siteBase(paths: string[]): string {
  const firsts = paths.map((path) => path.split("/").filter((part) => part.length > 0)[0]).filter((part): part is string => part !== undefined && !part.includes("."));
  const first = firsts[0];
  if (first === undefined || paths.length === 0) return "";
  if (!paths.every((path) => path === `/${first}` || path.startsWith(`/${first}/`))) return "";
  return `/${first}`;
}

function folded(siteUrl: string, page: KnownPage): string {
  if (page.foldKey.length > 0) return page.foldKey;
  try {
    const origin = new URL(siteUrl).origin;
    const path = page.path.startsWith("/") ? page.path : `/${page.path}`;
    return foldKey(`${origin}${path}`);
  } catch {
    return page.path;
  }
}

function leafOf(siteUrl: string, page: KnownPage): string {
  const parts = leafParts(siteUrl, page);
  return parts[parts.length - 1] ?? "";
}

function leafParts(siteUrl: string, page: KnownPage): string[] {
  return pathnameOf(siteUrl, page).split("/").filter((part) => part.length > 0).map((part) => part.replace(/\.html?$/i, "").toLowerCase());
}

function pathnameOf(siteUrl: string, page: KnownPage): string {
  try {
    return new URL(folded(siteUrl, page)).pathname;
  } catch {
    return page.path.length > 0 ? page.path : "/";
  }
}

function tokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0 && !STOP.has(word))
    .map(stem);
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("es") && !word.endsWith("ss")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function slugify(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

type StoredPage = {
  foldKey?: string;
  finalUrl?: string;
  html?: boolean;
  fileKind?: string;
  pageType?: string;
  title?: string | null;
  headings?: { level: number; text: string }[];
  extract?: { title?: string | null; headings?: { level: number; text: string }[] };
};

function isPage(row: StoredPage): boolean {
  return row.fileKind !== "file" && row.html !== false;
}

function toKnown(row: StoredPage): KnownPage {
  const headings = row.headings ?? row.extract?.headings ?? [];
  const h1 = headings.find((heading) => heading.level === 1)?.text ?? "";
  const title = row.title ?? row.extract?.title ?? "";
  const href = row.finalUrl ?? "";
  return {
    path: href.length > 0 ? pathOf(href) : "",
    title: title ?? "",
    h1,
    pageType: row.pageType ?? "",
    foldKey: row.foldKey ?? "",
    href,
  };
}
