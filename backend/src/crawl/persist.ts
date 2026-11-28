import type { Db } from "mongodb";
import { z } from "zod";

import { keywordsAcross, RETAIN_FULL_RUNS, TEXT_BUDGET } from "../../../seo/src/assemble";
import { TEXT_CAP, type CapturedImage, type CapturedLink, type PageCapture } from "../../../seo/src/capture";
import type { SiteRecord } from "../../../seo/src/assemble";
import { insertAudit } from "../store";

const pageSchema = z.object({
  schemaVersion: z.number().int(),
  foldKey: z.string().min(1).max(500),
  finalUrl: z.string().max(2000),
  text: z.string().max(TEXT_CAP),
}).passthrough();

const linkSchema = z.object({
  from: z.string().min(1).max(500),
  to: z.string().max(2000),
  anchor: z.string().max(200),
  internal: z.boolean(),
}).passthrough();

export async function ensureCrawlIndexes(db: Db): Promise<void> {
  await db.collection("crawl_runs").createIndex({ targetId: 1, startedAt: -1 });
  await db.collection("crawl_pages").createIndex({ runId: 1, foldKey: 1 });
  await db.collection("crawl_pages").createIndex({ runId: 1, pageType: 1 });
  await db.collection("crawl_findings").createIndex({ runId: 1, ruleId: 1 });
  await db.collection("crawl_findings").createIndex({ runId: 1, foldKey: 1 });
  await db.collection("crawl_content").createIndex({ runId: 1, foldKey: 1 });
  await db.collection("crawl_links").createIndex({ runId: 1, from: 1 });
  await db.collection("crawl_links").createIndex({ runId: 1, to: 1 });
  await db.collection("crawl_images").createIndex({ runId: 1, pageFoldKey: 1 });
  await db.collection("crawl_site").createIndex({ runId: 1, targetId: 1 });
  await db.collection("crawl_clusters").createIndex({ runId: 1 });
}

export async function saveCapturedPage(db: Db, input: { runId: string; targetId: string; page: PageCapture; links: CapturedLink[]; images: CapturedImage[]; textUsed: { bytes: number } }): Promise<string[]> {
  void input.links;
  void input.images;
  const caps: string[] = [];
  let text = input.page.text;
  if (input.textUsed.bytes + text.length > TEXT_BUDGET) {
    text = "";
    caps.push("text-budget");
  }
  input.textUsed.bytes += text.length;
  const content = pageSchema.safeParse({ ...input.page, text, runId: input.runId, targetId: input.targetId });
  if (!content.success) {
    return ["rejected-page"];
  }
  await db.collection("crawl_content").insertOne({ ...content.data, textTruncated: input.page.textTruncated || caps.includes("text-budget") });
  return caps;
}

export async function saveEdges(db: Db, input: { runId: string; targetId: string; links: CapturedLink[]; images: CapturedImage[] }): Promise<string[]> {
  const caps: string[] = [];
  const links = input.links.slice(0, 4000).flatMap((link) => {
    const parsed = linkSchema.safeParse({ ...link, anchor: link.anchor.slice(0, 200), runId: input.runId, targetId: input.targetId });
    return parsed.success ? [parsed.data] : [];
  });
  if (links.length < input.links.length) caps.push("links");
  if (links.length > 0) await db.collection("crawl_links").insertMany(links);
  const images = input.images.slice(0, 2000).map((image) => ({ ...image, runId: input.runId, targetId: input.targetId, alt: (image.alt ?? "").slice(0, 300) }));
  if (images.length < input.images.length) caps.push("images");
  if (images.length > 0) await db.collection("crawl_images").insertMany(images);
  return caps;
}

export async function applyRenames(db: Db, runId: string, renames: { from: string; to: string }[]): Promise<void> {
  for (const rename of renames) {
    await db.collection("crawl_content").updateMany({ runId, foldKey: rename.from }, { $set: { foldKey: rename.to } });
  }
}

export async function saveSite(db: Db, input: { runId: string; targetId: string; site: SiteRecord }): Promise<void> {
  const site = {
    ...input.site,
    robotsText: input.site.robotsText.slice(0, 20_000),
    llmsText: input.site.llmsText.slice(0, 20_000),
    runId: input.runId,
    targetId: input.targetId,
  };
  await db.collection("crawl_site").insertOne(site);
  if (input.site.clusters.length > 0) {
    await db.collection("crawl_clusters").insertMany(input.site.clusters.map((cluster) => ({ ...cluster, runId: input.runId, targetId: input.targetId })));
  }
}

export async function pruneOldRuns(db: Db, targetId: string, keep = RETAIN_FULL_RUNS): Promise<void> {
  const runs = await db.collection<{ runId: string; finishedAt?: string | null; pruned?: boolean }>("crawl_runs").find({ targetId, status: "completed" }).sort({ finishedAt: -1 }).toArray();
  const drop = runs.slice(keep).filter((run) => run.pruned !== true);
  for (const run of drop) {
    const [content, links, images] = await Promise.all([
      db.collection("crawl_content").deleteMany({ runId: run.runId }),
      db.collection("crawl_links").deleteMany({ runId: run.runId }),
      db.collection("crawl_images").deleteMany({ runId: run.runId }),
    ]);
    await db.collection("crawl_runs").updateOne({ runId: run.runId }, { $set: { pruned: true } });
    await insertAudit(db, {
      action: "crawl_pruned",
      actor: "worker",
      targetId,
      at: new Date(),
      details: { runId: run.runId, content: content.deletedCount, links: links.deletedCount, images: images.deletedCount },
    });
  }
}

export async function assignKeywords(db: Db, runId: string): Promise<void> {
  const rows = await db.collection<{ foldKey: string; text?: string }>("crawl_content").find({ runId }, { projection: { _id: 0, foldKey: 1, text: 1 } }).toArray();
  const ranked = keywordsAcross(rows.map((row) => ({ foldKey: row.foldKey, text: (row.text ?? "").slice(0, 8000) })));
  for (const [foldKey, keywords] of ranked) {
    await db.collection("crawl_content").updateOne({ runId, foldKey }, { $set: { keywords } });
  }
}

export async function clearDetails(db: Db, runId: string): Promise<void> {
  await Promise.all([
    db.collection("crawl_content").deleteMany({ runId }),
    db.collection("crawl_links").deleteMany({ runId }),
    db.collection("crawl_images").deleteMany({ runId }),
    db.collection("crawl_site").deleteMany({ runId }),
    db.collection("crawl_clusters").deleteMany({ runId }),
  ]);
}

export async function retentionSetting(db: Db): Promise<number> {
  const saved = await db.collection("settings").findOne({ recordId: "app" });
  const value = saved && typeof saved === "object" && "crawlRetention" in saved ? Number(saved.crawlRetention) : RETAIN_FULL_RUNS;
  if (!Number.isFinite(value) || value < 1) return RETAIN_FULL_RUNS;
  return Math.min(50, Math.floor(value));
}
