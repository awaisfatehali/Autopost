import type { Db } from "mongodb";

import { SIMILAR_DISTANCE } from "../../../seo/src/assemble";
import { hamming, simhash } from "../../../seo/src/capture";
import { ruleCopy } from "../../../seo/src/registry";
import { scanReady, type SiteScan } from "../scan/map";
import { buildAiContext, type AiContextInput } from "./ai-context";

type RunDoc = { runId: string; targetId: string; status: string; finishedAt?: string | null; siteUrl?: string; schemaVersion?: number; crawlerVersion?: string; counts?: unknown; files?: unknown; comparison?: unknown; pruned?: boolean };

export async function getRun(db: Db, targetId: string, runId?: string): Promise<RunDoc | null> {
  if (runId !== undefined && runId.length > 0) {
    const chosen = await db.collection<RunDoc>("crawl_runs").findOne({ runId, targetId }, { projection: { _id: 0 } });
    return chosen;
  }
  return db.collection<RunDoc>("crawl_runs").find({ targetId, status: "completed" }, { projection: { _id: 0 } }).sort({ finishedAt: -1 }).limit(1).next();
}

export async function getSiteRecord(db: Db, runId: string, targetId: string): Promise<Record<string, unknown> | null> {
  return db.collection("crawl_site").findOne({ runId, targetId }, { projection: { _id: 0 } });
}

export async function getPage(db: Db, runId: string, targetId: string, foldKey: string): Promise<Record<string, unknown> | null> {
  const page = await db.collection("crawl_pages").findOne({ runId, foldKey }, { projection: { _id: 0 } });
  if (page === null) return null;
  const content = await db.collection("crawl_content").findOne({ runId, foldKey, targetId }, { projection: { _id: 0, text: 0 } });
  return { ...v1Page(page), ...(content ?? {}), schemaVersion: content?.schemaVersion ?? page.schemaVersion ?? 1 };
}

export async function listPages(db: Db, runId: string, filter: { pageType?: string; q?: string }, paging: { skip: number; limit: number }): Promise<Record<string, unknown>[]> {
  const query: Record<string, unknown> = { runId };
  if (filter.pageType !== undefined && filter.pageType.length > 0) query.pageType = filter.pageType;
  const rows = await db.collection("crawl_pages").find(query, { projection: { _id: 0 } }).skip(paging.skip).limit(Math.min(200, paging.limit)).toArray();
  return rows.map(v1Page);
}

export async function getFindings(db: Db, runId: string, ruleId?: string): Promise<{ ruleId: string; foldKey: string; paths: string[]; evidence?: string; current?: Record<string, string>; fixability?: string }[]> {
  const query: Record<string, unknown> = { runId };
  if (ruleId !== undefined) query.ruleId = ruleId;
  const rows = await db.collection<{ ruleId: string; foldKey: string; paths?: string[]; evidence?: string; current?: Record<string, string>; fixability?: string }>("crawl_findings").find(query, { projection: { _id: 0 } }).toArray();
  return rows.map((row) => ({ ...row, paths: row.paths ?? [], fixability: row.fixability ?? ruleCopy(row.ruleId)?.fixability ?? "manual" }));
}

export async function getFindingsForPage(db: Db, runId: string, foldKey: string): Promise<Record<string, unknown>[]> {
  const rows = await db.collection("crawl_findings").find({ runId, foldKey }, { projection: { _id: 0 } }).toArray();
  return rows.map((row) => ({ ...row, fixability: row.fixability ?? ruleCopy(String(row.ruleId))?.fixability ?? "manual" }));
}

export async function getLinks(db: Db, runId: string, targetId: string, pageFoldKey: string, direction: "in" | "out"): Promise<Record<string, unknown>[]> {
  const query = direction === "out" ? { runId, targetId, from: pageFoldKey } : { runId, targetId, targetFoldKey: pageFoldKey };
  return db.collection("crawl_links").find(query, { projection: { _id: 0 } }).limit(200).toArray();
}

export async function getImages(db: Db, runId: string, targetId: string, pageFoldKey: string): Promise<Record<string, unknown>[]> {
  return db.collection("crawl_images").find({ runId, targetId, pageFoldKey }, { projection: { _id: 0 } }).limit(80).toArray();
}

export async function getContent(db: Db, runId: string, targetId: string, foldKey: string, maxChars: number): Promise<{ text: string; truncated: boolean; summary: string; keywords: string[] } | null> {
  const row = await db.collection<{ text?: string; summary?: string; keywords?: string[] }>("crawl_content").findOne({ runId, targetId, foldKey }, { projection: { _id: 0, text: 1, summary: 1, keywords: 1 } });
  if (row?.text !== undefined) {
    const cap = Math.max(0, maxChars);
    return { text: row.text.slice(0, cap), truncated: row.text.length > cap, summary: row.summary ?? "", keywords: row.keywords ?? [] };
  }
  const page = await db.collection<{ extract?: { headings?: { text: string }[]; title?: string | null } }>("crawl_pages").findOne({ runId, foldKey }, { projection: { _id: 0, extract: 1 } });
  if (page === null) return null;
  const text = page.extract?.headings?.map((heading) => heading.text).join(" ") ?? "";
  return { text: text.slice(0, maxChars), truncated: text.length > maxChars, summary: text.slice(0, 300), keywords: [] };
}

export async function findSimilarPages(db: Db, runId: string, targetId: string, textOrFoldKey: string, threshold = SIMILAR_DISTANCE): Promise<{ foldKey: string; distance: number }[]> {
  const rows = await db.collection<{ foldKey: string; simhash?: string; text?: string }>("crawl_content").find({ runId, targetId }, { projection: { _id: 0, foldKey: 1, simhash: 1, text: 1 } }).toArray();
  const known = rows.find((row) => row.foldKey === textOrFoldKey);
  const signature = known?.simhash ?? simhash(textOrFoldKey);
  return rows
    .filter((row) => row.foldKey !== textOrFoldKey && typeof row.simhash === "string")
    .map((row) => ({ foldKey: row.foldKey, distance: hamming(signature, row.simhash ?? "") }))
    .filter((row) => row.distance <= threshold)
    .sort((a, b) => a.distance - b.distance || a.foldKey.localeCompare(b.foldKey));
}

export async function getDuplicateClusters(db: Db, runId: string, targetId: string): Promise<Record<string, unknown>[]> {
  return db.collection("crawl_clusters").find({ runId, targetId }, { projection: { _id: 0 } }).toArray();
}

export async function getFacts(db: Db, runId: string, targetId: string, kind?: string): Promise<Record<string, unknown>[]> {
  const site = await db.collection<{ facts?: { kind: string }[] }>("crawl_site").findOne({ runId, targetId }, { projection: { _id: 0, facts: 1 } });
  const facts = site?.facts ?? [];
  return kind === undefined ? facts : facts.filter((fact) => fact.kind === kind);
}

export async function getTopicCoverage(db: Db, runId: string, targetId: string): Promise<{ term: string; pages: number }[]> {
  const site = await db.collection<{ topics?: { term: string; pages: number }[] }>("crawl_site").findOne({ runId, targetId }, { projection: { _id: 0, topics: 1 } });
  return site?.topics ?? [];
}

export async function getPageModel(db: Db, targetId: string, foldKey: string, now = new Date()): Promise<Record<string, unknown> | null> {
  const run = await getRun(db, targetId);
  if (run === null) return null;
  const page = await getPage(db, run.runId, targetId, foldKey);
  if (page === null) return null;
  const [findings, content, links, images, scan] = await Promise.all([
    getFindingsForPage(db, run.runId, foldKey),
    getContent(db, run.runId, targetId, foldKey, 2000),
    getLinks(db, run.runId, targetId, foldKey, "out"),
    getImages(db, run.runId, targetId, foldKey),
    db.collection<SiteScan>("site_scans").findOne({ targetId }, { projection: { _id: 0 } }),
  ]);
  const scanNote = scan === null ? "The repo scan has not been run." : scanReady(scan, now, scan.headSha) ?? "The repo scan is confirmed.";
  const mapped = scan?.files.find((file) => file.urlPath === foldKey || file.urlPath.endsWith(foldKey));
  return {
    runId: run.runId,
    crawledAt: run.finishedAt ?? null,
    page,
    content,
    findings,
    links,
    images,
    scan: {
      state: scan === null ? "missing" : scanNote === "The repo scan is confirmed." ? "confirmed" : "stale",
      note: scanNote,
      file: mapped ?? null,
    },
  };
}

export async function buildStoredContext(db: Db, targetId: string, task: string, tokenBudget: number, pageFoldKey?: string): Promise<{ text: string; included: string[]; truncated: boolean }> {
  const run = await getRun(db, targetId);
  const profile = await db.collection<{ businessName?: string; allowedFacts?: string[] }>("profiles").findOne({ recordId: "client" });
  if (run === null) {
    return buildAiContext({
      task,
      tokenBudget,
      profile: { businessName: profile?.businessName ?? "", allowedFacts: profile?.allowedFacts ?? [] },
      runId: "none",
      at: "",
      site: { inventory: "No crawl is stored yet.", topics: "", gaps: "" },
      pages: [],
      facts: [],
      findings: [],
    });
  }
  const site = await db.collection<{ inventory?: Record<string, number>; topics?: { term: string }[]; facts?: AiContextInput["facts"] }>("crawl_site").findOne({ runId: run.runId, targetId });
  const pages = await db.collection<{ foldKey: string; title?: string | null; headings?: { text: string }[]; summary?: string; keywords?: string[]; extract?: { title?: string | null; headings?: { text: string }[] } }>("crawl_content").find({ runId: run.runId, targetId }, { projection: { _id: 0 } }).limit(30).toArray();
  const fallback = pages.length === 0 ? await db.collection<{ foldKey: string; extract?: { title?: string | null; headings?: { text: string }[] } }>("crawl_pages").find({ runId: run.runId }, { projection: { _id: 0, foldKey: 1, extract: 1 } }).limit(30).toArray() : [];
  const source = pages.length > 0 ? pages : fallback.map((page) => ({ foldKey: page.foldKey, title: page.extract?.title, headings: page.extract?.headings, summary: page.extract?.headings?.map((item) => item.text).join(" ") ?? "", keywords: [] as string[] }));
  const findings = await db.collection<{ ruleId: string; evidence: string; foldKey: string }>("crawl_findings").find({ runId: run.runId }, { projection: { _id: 0, ruleId: 1, evidence: 1, foldKey: 1 } }).limit(40).toArray();
  return buildAiContext({
    task,
    tokenBudget,
    profile: { businessName: profile?.businessName ?? "", allowedFacts: profile?.allowedFacts ?? [] },
    runId: run.runId,
    at: run.finishedAt ?? "",
    site: {
      inventory: JSON.stringify(site?.inventory ?? {}),
      topics: (site?.topics ?? []).map((topic) => topic.term).join(", "),
      gaps: "",
    },
    pages: source.map((page) => ({
      foldKey: page.foldKey,
      title: page.title ?? "",
      headings: (page.headings ?? []).map((item) => item.text).join("; "),
      summary: page.summary ?? "",
      keywords: (page.keywords ?? []).join(", "),
    })),
    facts: site?.facts ?? [],
    findings: findings.filter((finding) => pageFoldKey === undefined || finding.foldKey === pageFoldKey || finding.foldKey.startsWith("site:")).map((finding) => ({ ruleId: finding.ruleId, evidence: finding.evidence })),
    ...(pageFoldKey === undefined ? {} : { focusFoldKey: pageFoldKey }),
  });
}

function v1Page(page: Record<string, unknown>): Record<string, unknown> {
  if (page.schemaVersion !== undefined) return page;
  const extract = page.extract as { title?: string | null; description?: string | null; headings?: { level: number; text: string }[] } | undefined;
  return { ...page, schemaVersion: 1, title: extract?.title ?? null, description: extract?.description ?? null, headings: extract?.headings ?? [] };
}
