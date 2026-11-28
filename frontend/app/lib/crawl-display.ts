import { fixKind } from "./fixable";

const TRACKING = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
  "gclid", "fbclid", "mc_cid", "mc_eid", "igshid", "ref", "ref_src",
]);

export function foldKey(input: string): string {
  const url = new URL(input);
  url.hash = "";
  url.protocol = "https:";
  let host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);
  url.hostname = host;
  url.port = "";
  let path = decodeURI(url.pathname);
  path = path.replace(/\/index\.html?$/i, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");
  if (path.length === 0) path = "/";
  url.pathname = path;
  const kept = [...url.searchParams.entries()].filter(([name]) => !TRACKING.has(name.toLowerCase()));
  kept.sort((left, right) => left[0] === right[0] ? left[1].localeCompare(right[1]) : left[0].localeCompare(right[0]));
  url.search = "";
  for (const [name, value] of kept) url.searchParams.append(name, value);
  return url.toString();
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  const word = count === 1 ? singular : (pluralForm ?? `${singular}s`);
  return `${count} ${word}`;
}

export function verb(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

export function aliasNote(addresses: number, pages: number): string | null {
  const extra = addresses - pages;
  if (extra <= 0) {
    return null;
  }
  return `${plural(addresses, "address", "addresses")} checked. ${extra} of them ${verb(extra, "shows", "show")} the same page as another.`;
}

export function siteBasePath(paths: string[]): string {
  const firsts = paths.map((path) => path.split("/").filter((part) => part.length > 0)[0]).filter((part): part is string => part !== undefined);
  const first = firsts[0];
  if (first === undefined || first.includes(".")) {
    return "";
  }
  if (!firsts.every((part) => part === first)) {
    return "";
  }
  if (!paths.every((path) => path === `/${first}` || path.startsWith(`/${first}/`))) {
    return "";
  }
  return `/${first}`;
}

export function relativeSitePath(path: string, basePath: string): string {
  const normal = path.startsWith("/") ? path : `/${path}`;
  if (basePath.length > 0 && (normal === basePath || normal.startsWith(`${basePath}/`))) {
    const rest = normal.slice(basePath.length);
    return rest.length === 0 ? "/" : rest;
  }
  return normal.length === 0 ? "/" : normal;
}

export function foldPath(pathOrUrl: string): string {
  if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) {
    return foldKey(pathOrUrl);
  }
  const path = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return foldKey(`https://site.example${path}`);
}

export type FoldSource = {
  path: string;
  requestedPath: string;
  finalUrl: string;
  foldKey: string;
  title: string | null;
  status: number | null;
  html: boolean;
  fileKind: "page" | "file";
  via: string;
  canonical: string | null;
  loadTimeMs?: number | null;
};

export type FoldedPage = FoldSource & {
  displayPath: string;
  aliases: string[];
  openUrl: string;
};

export function foldPageRows(pages: FoldSource[]): FoldedPage[] {
  const base = siteBasePath(pages.map((page) => page.path));
  const groups = new Map<string, FoldSource[]>();
  for (const page of pages) {
    const key = foldPath(page.finalUrl.length > 0 ? page.finalUrl : page.path);
    const list = groups.get(key) ?? [];
    list.push(page);
    groups.set(key, list);
  }
  return [...groups.values()].map((group) => {
    const preferred = [...group].sort((left, right) => pathScore(left.path) - pathScore(right.path))[0];
    if (preferred === undefined) {
      throw new Error("A page group was empty.");
    }
    const displayPath = tidyPath(relativeSitePath(preferred.path, base));
    const aliases = [...new Set(group.flatMap((page) => [page.path, page.requestedPath]).map((path) => tidyPath(relativeSitePath(path, base))))]
      .filter((path) => path !== displayPath);
    return { ...preferred, displayPath, aliases, openUrl: preferred.finalUrl };
  });
}

function tidyPath(path: string): string {
  if (path.length > 1) {
    return path.replace(/\/+$/, "");
  }
  return path.length === 0 ? "/" : path;
}

function pathScore(path: string): number {
  return /\/index\.html?$/i.test(path) ? 1_000 + path.length : path.length;
}

export function pageStatus(attention: number, improvements: number): { tone: "good" | "attention" | "improve"; label: string } {
  if (attention > 0) {
    return { tone: "attention", label: "Needs attention" };
  }
  if (improvements > 0) {
    return { tone: "improve", label: plural(improvements, "improvement") };
  }
  return { tone: "good", label: "Good" };
}

export function foundVia(via: string): string {
  if (via === "sitemap") return "Listed in your sitemap";
  if (via === "both") return "Both";
  return "Linked from another page";
}

export function loadLabel(status: number | null): string {
  if (status !== null && status >= 200 && status < 400) return "Loaded fine";
  return "The page did not load";
}

export function fixableFindings(ruleIds: string[]): number {
  return ruleIds.filter((ruleId) => fixKind(ruleId) !== "manual").length;
}

export function summaryLine(input: { pages: number; improvements: number; attention: number; fixable: number; scanReady: boolean }): string {
  if (input.attention === 0 && input.improvements === 0) {
    return "Your site looks healthy. We did not find any problems.";
  }
  const healthy = input.attention === 0 ? "Your site looks healthy. " : "";
  const issues = input.attention + input.improvements;
  const kind = input.attention > 0 && input.improvements === 0 ? "problems" : "small improvements";
  const fixable = input.scanReady
    ? `${input.fixable} of them can be fixed in one click.`
    : `${input.fixable} of them can be fixed once GitHub is connected.`;
  return `${healthy}We found ${plural(issues, kind === "problems" ? "problem" : "small improvement", kind)} across ${plural(input.pages, "page")}${input.fixable > 0 ? `, and ${fixable}` : "."}`;
}

export function scanChip(ready: boolean, message: string): string {
  const text = message.toLowerCase();
  if (text.includes("installation") || text.includes("not connected") || text.includes("profile")) {
    return "Not connected";
  }
  if (text.includes("out of date")) {
    return "Scan out of date";
  }
  if (ready) {
    return "GitHub: connected, scan confirmed";
  }
  return "Scan not confirmed";
}

export function queuedIsStale(status: string, seenAt: string | null, now: Date): boolean {
  if (status !== "queued" || seenAt === null) {
    return false;
  }
  return now.getTime() - new Date(seenAt).getTime() > 2 * 60 * 1000;
}

export function crawlPhase(run: { status: string; stopReason: string | null; comparison: { baseline: boolean; previousFinishedAt: string | null } } | null): "empty" | "running" | "failed" | "cancelled" | "robots" | "limit" | "timeout" | "first" | "ready" {
  if (run === null) return "empty";
  if (run.status === "queued" || run.status === "running") return "running";
  if (run.stopReason === "robots") return "robots";
  if (run.stopReason === "page_limit") return "limit";
  if (run.stopReason === "timeout") return "timeout";
  if (run.status === "failed") return "failed";
  if (run.status === "cancelled") return "cancelled";
  if (run.comparison.baseline || run.comparison.previousFinishedAt === null) return "first";
  return "ready";
}

export function historyStatus(status: string): string {
  if (status === "completed") return "Completed";
  if (status === "cancelled") return "Cancelled";
  if (status === "failed") return "Didn't finish";
  if (status === "running") return "Running";
  return "Waiting to start";
}

export function improvementDelta(current: number, previous: number | null): string {
  const base = plural(current, "improvement");
  if (previous === null) return base;
  const diff = current - previous;
  if (diff === 0) return `${base}, no change`;
  if (diff > 0) return `${base}, up ${diff}`;
  return `${base}, down ${Math.abs(diff)}`;
}

const DEFAULT_ZONE = "Asia/Karachi";

export function friendlyWhen(iso: string, now: Date, timeZone = DEFAULT_ZONE): { label: string; exact: string; ago: string } {
  const date = new Date(iso);
  const exact = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "full", timeStyle: "short" }).format(date);
  const ago = relativeAgo(date, now);
  const time = clock(date, timeZone);
  const day = dayRelation(date, now, timeZone);
  if (day === "today") return { label: `today at ${time}`, exact, ago };
  if (day === "yesterday") return { label: `yesterday at ${time}`, exact, ago };
  return { label: `${dayLabel(date, timeZone)} at ${time}`, exact, ago };
}

export function historyWhen(iso: string, now: Date, timeZone = DEFAULT_ZONE): string {
  const date = new Date(iso);
  const time = clock(date, timeZone);
  const day = dayRelation(date, now, timeZone);
  if (day === "today") return `Today, ${time}`;
  if (day === "yesterday") return `Yesterday, ${time}`;
  return `${dayLabel(date, timeZone)}, ${time}`;
}

export function sinceLabel(iso: string, now: Date, timeZone = DEFAULT_ZONE): string {
  const date = new Date(iso);
  if (dayRelation(date, now, timeZone) === "today") {
    return `since your crawl at ${clock(date, timeZone)}`;
  }
  return `since your crawl on ${dayLabel(date, timeZone)}`;
}

function relativeAgo(date: Date, now: Date): string {
  const minutes = Math.round((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  const days = Math.round(hours / 24);
  return `${plural(days, "day")} ago`;
}

function clock(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(date);
}

function dayLabel(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(date);
}

function dayRelation(date: Date, now: Date, timeZone: string): "today" | "yesterday" | "other" {
  const current = dayKey(now, timeZone);
  const target = dayKey(date, timeZone);
  if (current === target) return "today";
  const yesterday = dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000), timeZone);
  if (target === yesterday) return "yesterday";
  return "other";
}

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function menuStep(index: number, key: string, length: number): { index?: number; close?: boolean } {
  if (length <= 0) return {};
  if (key === "Escape") return { close: true };
  if (key === "Home") return { index: 0 };
  if (key === "End") return { index: length - 1 };
  if (key === "ArrowDown") return { index: (index + 1 + length) % length };
  if (key === "ArrowUp") return { index: (index - 1 + length) % length };
  return {};
}
