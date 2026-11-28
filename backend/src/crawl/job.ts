import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";

import { CRAWLER_VERSION, SCHEMA_VERSION } from "../../../seo/src/capture";
import { clampLimits, crawlSite, loadRenderer, readPageSpeed, type AuditFinding, type CrawlLimits, type CrawlOutput, type CrawlPageRecord, type PageSpeedMetrics } from "../../../seo/src/index";
import { applyRenames, assignKeywords, clearDetails, pruneOldRuns, retentionSetting, saveCapturedPage, saveEdges, saveSite } from "./persist";
import type { AppEnv } from "../env";
import { noteRecrawl } from "../fix/service";
import { insertAudit, insertJob, jobs, readProfile } from "../store";
import { previousForComparison, type ClientProfile } from "../profile/target";

export type CrawlRun = {
  runId: string;
  jobId: string;
  targetId: string;
  siteUrl: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  trigger: "manual" | "scheduled";
  startedAt: string | null;
  finishedAt: string | null;
  limits: CrawlLimits;
  stopReason: CrawlOutput["stopReason"] | null;
  message: string;
  previousRunId: string | null;
  counts: CrawlOutput["counts"];
  comparison: CrawlOutput["comparison"];
  files: CrawlOutput["files"];
  pagespeedSkipped: boolean;
  cancelRequested: boolean;
  schemaVersion?: number;
  crawlerVersion?: string;
  pruned?: boolean;
};

const runs = (db: Db) => db.collection<CrawlRun>("crawl_runs");
const pages = (db: Db) => db.collection<CrawlPageRecord & { runId: string }>("crawl_pages");
const findings = (db: Db) => db.collection<AuditFinding & { runId: string }>("crawl_findings");

export async function crawlLimitsOf(db: Db): Promise<CrawlLimits> {
  const saved = await db.collection("settings").findOne({ recordId: "app" });
  const crawl = saved && typeof saved === "object" && "crawl" in saved ? saved.crawl : null;
  return clampLimits(crawl as Partial<CrawlLimits> | null);
}

export async function saveCrawlLimits(db: Db, limits: CrawlLimits): Promise<void> {
  await db.collection("settings").updateOne({ recordId: "app" }, { $set: { crawl: clampLimits(limits), recordId: "app" } }, { upsert: true });
}

export async function startCrawl(db: Db, profile: ClientProfile, actor: string, now: Date): Promise<{ ok: true; run: CrawlRun } | { ok: false; message: string }> {
  const active = await jobs(db).countDocuments({ type: "crawl", status: { $in: ["queued", "running"] } });
  if (active > 0) {
    return { ok: false, message: "A crawl is already running." };
  }
  const limits = await crawlLimitsOf(db);
  const job = await insertJob(db, "crawl", profile.targetId, { trigger: "manual", siteUrl: profile.siteUrl }, now);
  const run: CrawlRun = {
    runId: randomUUID(),
    jobId: job.jobId,
    targetId: profile.targetId,
    siteUrl: profile.siteUrl,
    status: "queued",
    trigger: "manual",
    startedAt: null,
    finishedAt: null,
    limits,
    stopReason: null,
    message: "Waiting for the worker.",
    previousRunId: null,
    counts: { addresses: 0, pages: 0, attention: 0, improvements: 0 },
    comparison: { baseline: true, previousFinishedAt: null, fixed: [], fresh: [], unchanged: 0, notRechecked: [] },
    files: { robots: false, sitemap: false, llms: false },
    pagespeedSkipped: true,
    cancelRequested: false,
  };
  await runs(db).insertOne(run);
  await jobs(db).updateOne({ jobId: job.jobId }, { $set: { "payload.runId": run.runId } });
  await insertAudit(db, { action: "crawl_started", actor, targetId: profile.targetId, at: now, details: { runId: run.runId, siteUrl: profile.siteUrl } });
  return { ok: true, run };
}

export async function requestCancel(db: Db, runId: string, actor: string, now: Date): Promise<boolean> {
  const run = await runs(db).findOne({ runId });
  if (run === null || (run.status !== "queued" && run.status !== "running")) {
    return false;
  }
  await runs(db).updateOne({ runId }, { $set: { cancelRequested: true } });
  await jobs(db).updateOne({ jobId: run.jobId }, { $set: { "payload.cancelRequested": true, updatedAt: now } });
  await insertAudit(db, { action: "crawl_cancelled", actor, targetId: run.targetId, at: now, details: { runId } });
  return true;
}

export async function executeCrawl(db: Db, jobId: string, env: AppEnv, now: Date): Promise<{ ok: true; progress: { percent: number; message: string } } | { ok: false; error: string }> {
  const job = await jobs(db).findOne({ jobId });
  const runId = typeof job?.payload.runId === "string" ? job.payload.runId : "";
  const run = runId.length > 0 ? await runs(db).findOne({ runId }) : null;
  if (job === null || run === null) {
    return { ok: false, error: "The crawl could not be found." };
  }
  if (run.cancelRequested) {
    await complete(db, run, emptyCancelled(run), now, "crawl_cancelled", []);
    return { ok: true, progress: { percent: 100, message: "The crawl was cancelled." } };
  }
  await runs(db).updateOne({ runId }, { $set: { status: "running", startedAt: now.toISOString(), message: "Checking pages." } });
  await clearDetails(db, runId);
  const textUsed = { bytes: 0 };
  const caps: string[] = [];
  const earlier = await runs(db).find({ targetId: run.targetId, status: "completed", finishedAt: { $ne: null } }).toArray();
  const previousRef = previousForComparison({ targetId: run.targetId, finishedAt: new Date(now.getTime() + 1).toISOString() }, earlier.flatMap((item) => item.finishedAt === null ? [] : [{ ...item, finishedAt: item.finishedAt }]));
  let previous: { findings: { ruleId: string; foldKey: string }[]; finishedAt: string } | null = null;
  if (previousRef !== null) {
    const rows = await findings(db).find({ runId: previousRef.runId }).toArray();
    previous = { findings: rows.map((row) => ({ ruleId: row.ruleId, foldKey: row.foldKey })), finishedAt: previousRef.finishedAt };
    await runs(db).updateOne({ runId }, { $set: { previousRunId: previousRef.runId } });
  }
  const profile = await readProfile(db);
  try {
    const render = await loadRenderer();
    const output = await crawlSite({
      siteUrl: run.siteUrl,
      limits: run.limits,
      ignoreRobots: profile?.ignoreRobots === true,
      allowLoopback: env.allowLoopback,
      previous,
      ...(render === undefined ? {} : { render }),
      pageSpeed: env.pageSpeedKey === null ? undefined : (url) => measurePageSpeed(db, env, url),
      onProgress: (checked, found) => {
        const percent = run.limits.pageCap === 0 ? 0 : Math.min(99, Math.round((checked / run.limits.pageCap) * 100));
        void jobs(db).updateOne({ jobId }, { $set: { progress: { percent, message: `${checked} of ${found} pages checked.` }, updatedAt: new Date() } });
        void runs(db).updateOne({ runId }, { $set: { message: `${checked} of ${found} pages checked.` } });
      },
      shouldStop: async () => {
        const current = await runs(db).findOne({ runId });
        return current?.cancelRequested === true;
      },
      onPage: async (part) => {
        caps.push(...await saveCapturedPage(db, { runId, targetId: run.targetId, page: part.page, links: part.links, images: part.images, textUsed }));
      },
    });
    const action = output.stopReason === "cancelled" ? "crawl_cancelled" : output.status === "failed" ? "crawl_failed" : "crawl_finished";
    await complete(db, run, output, now, action, caps);
    return { ok: true, progress: { percent: 100, message: output.message } };
  } catch {
    await clearDetails(db, runId);
    await runs(db).updateOne({ runId }, { $set: { status: "failed", stopReason: "failed", message: "The crawl could not finish. Start it again.", finishedAt: now.toISOString() } });
    await insertAudit(db, { action: "crawl_failed", actor: "worker", targetId: run.targetId, at: now, details: { runId } });
    return { ok: false, error: "The crawl could not finish. Start it again." };
  }
}

async function complete(db: Db, run: CrawlRun, output: CrawlOutput, now: Date, action: string, caps: string[]): Promise<void> {
  const status = output.stopReason === "cancelled" ? "cancelled" : output.status === "failed" ? "failed" : output.status;
  await pages(db).deleteMany({ runId: run.runId });
  await findings(db).deleteMany({ runId: run.runId });
  if (output.pages.length > 0) {
    await pages(db).insertMany(output.pages.map((page) => ({ ...page, runId: run.runId })));
  }
  if (output.findings.length > 0) {
    await findings(db).insertMany(output.findings.map((finding) => ({ ...finding, runId: run.runId })));
  }
  await runs(db).updateOne({ runId: run.runId }, {
    $set: {
      status,
      stopReason: output.stopReason,
      message: output.message,
      finishedAt: now.toISOString(),
      counts: output.counts,
      comparison: output.comparison,
      files: output.files,
      pagespeedSkipped: output.pagespeedSkipped,
      schemaVersion: SCHEMA_VERSION,
      crawlerVersion: CRAWLER_VERSION,
    },
  });
  if (output.bundle !== null) {
    await applyRenames(db, run.runId, output.bundle.renames);
    caps.push(...await saveEdges(db, { runId: run.runId, targetId: run.targetId, links: output.bundle.links, images: output.bundle.images }));
    output.bundle.site.health.caps = [...new Set([...output.bundle.site.health.caps, ...caps])];
    await saveSite(db, { runId: run.runId, targetId: run.targetId, site: output.bundle.site });
    await assignKeywords(db, run.runId);
  }
  await pruneOldRuns(db, run.targetId, await retentionSetting(db));
  await insertAudit(db, { action, actor: "worker", targetId: run.targetId, at: now, details: { runId: run.runId, stopReason: output.stopReason } });
  await noteRecrawl(db, run.targetId, output.findings.map((finding) => ({ ruleId: finding.ruleId, foldKey: finding.foldKey })), now).catch(() => undefined);
}

function emptyCancelled(run: CrawlRun): CrawlOutput {
  return {
    status: "cancelled",
    stopReason: "cancelled",
    message: "The crawl was cancelled.",
    pages: [],
    findings: [],
    files: run.files,
    counts: run.counts,
    pagespeedSkipped: true,
    comparison: run.comparison,
    bundle: null,
  };
}

export async function listRuns(db: Db, targetId: string): Promise<CrawlRun[]> {
  return runs(db).find({ targetId }, { projection: { _id: 0 } }).sort({ startedAt: -1 }).limit(20).toArray();
}

export async function readRun(db: Db, runId: string): Promise<{ run: CrawlRun; pages: CrawlPageRecord[]; findings: AuditFinding[] } | null> {
  const run = await runs(db).findOne({ runId }, { projection: { _id: 0 } });
  if (run === null) {
    return null;
  }
  const [pageRows, findingRows] = await Promise.all([
    pages(db).find({ runId }, { projection: { _id: 0 } }).toArray(),
    findings(db).find({ runId }, { projection: { _id: 0 } }).toArray(),
  ]);
  return { run, pages: pageRows, findings: findingRows };
}

export async function failStaleCrawls(db: Db, now: Date, staleMs: number): Promise<void> {
  const stale = await jobs(db).find({ type: "crawl", status: "running", lockedAt: { $lte: new Date(now.getTime() - staleMs) } }).toArray();
  for (const job of stale) {
    await jobs(db).updateOne({ jobId: job.jobId }, { $set: { status: "failed", lastError: "The crawl stopped before it finished. Start it again.", lockedAt: null, lockedBy: null, finishedAt: now, updatedAt: now } });
    const runId = typeof job.payload.runId === "string" ? job.payload.runId : "";
    if (runId.length > 0) {
      await runs(db).updateOne({ runId }, { $set: { status: "failed", stopReason: "failed", message: "The crawl stopped before it finished. Start it again.", finishedAt: now.toISOString() } });
    }
  }
}

export function publicRun(run: CrawlRun): CrawlRun {
  return run;
}

async function measurePageSpeed(db: Db, env: AppEnv, url: string): Promise<PageSpeedMetrics | null> {
  if (env.pageSpeedKey === null || env.pageSpeedDailyCap <= 0) {
    return null;
  }
  const day = new Date().toISOString().slice(0, 10);
  const budget = db.collection<{ day: string; used: number }>("pagespeed_budget");
  const row = await budget.findOne({ day });
  if ((row?.used ?? 0) >= env.pageSpeedDailyCap) {
    return null;
  }
  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", url);
  endpoint.searchParams.set("strategy", "mobile");
  endpoint.searchParams.set("category", "performance");
  endpoint.searchParams.set("key", env.pageSpeedKey);
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      return null;
    }
    const metrics = readPageSpeed(await response.json());
    if (metrics === null) {
      return null;
    }
    await budget.updateOne({ day }, { $inc: { used: 1 }, $setOnInsert: { day } }, { upsert: true });
    return metrics;
  } catch {
    return null;
  }
}
