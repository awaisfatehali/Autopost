import type { Db } from "mongodb";

import { enqueueDueBlog, isAutopost, publishAutopost, runWeeklyPost } from "../content/autopost";
import { runContentJob } from "../content/service";
import { failStaleCrawls, executeCrawl } from "../crawl/job";
import { pollOpenFixes } from "../fix/service";
import { recoverStale, claimJob, finishJob } from "../jobs/claim";
import { runJob } from "../jobs/run";
import { loadEnv } from "../env";
import { runSocialPass } from "../social/service";
import { jobs } from "../store";

let lastFixPoll = 0;
let lastSocialPass = 0;

async function contentJob(db: Db, draftId: unknown, autopost: boolean, now: Date): Promise<{ ok: true; progress: { percent: number; message: string } } | { ok: false; error: string }> {
  if (typeof draftId !== "string") {
    return { ok: false, error: "That draft was not found." };
  }
  try {
    const result = await runContentJob(db, loadEnv(), draftId, now);
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    if (!autopost) {
      return { ok: true, progress: { percent: 100, message: "The draft is ready to review." } };
    }
    const posted = await publishAutopost(db, loadEnv(), draftId, now);
    return posted.ok ? { ok: true, progress: { percent: 100, message: "The weekly post is on the site." } } : { ok: false, error: posted.error };
  } catch {
    return { ok: false, error: "The draft could not be written." };
  }
}

export async function workerPass(db: Db, workerId: string, now: Date, staleMs = 120_000): Promise<string | null> {
  await enqueueDueBlog(db, now);
  const collection = jobs(db);
  if (workerId === "scheduler" || now.getTime() - lastSocialPass >= 5 * 60 * 1000) {
    lastSocialPass = now.getTime();
    try {
      await runSocialPass(db, loadEnv(), now);
    } catch {
      // The next pass tries again. A slot is still attempted only once.
    }
  }
  if (workerId === "scheduler") {
    await recoverStale(collection, now, staleMs);
    const weekly = await finishClaim(db, collection, workerId, now, { type: "weekly" });
    if (weekly?.ok === true) {
      await finishClaim(db, collection, workerId, now, { type: "blog", autopost: true });
    }
  }
  await failStaleCrawls(db, now, staleMs);
  if (now.getTime() - lastFixPoll >= 5 * 60 * 1000) {
    lastFixPoll = now.getTime();
    try {
      await pollOpenFixes(db, loadEnv(), now);
    } catch {
      // A pass with no server environment still claims jobs. The worker process loads the environment before this loop.
    }
  }
  await recoverStale(collection, now, staleMs);
  const claimed = await finishClaim(db, collection, workerId, now);
  return claimed === null ? null : claimed.jobId;
}

async function finishClaim(db: Db, collection: ReturnType<typeof jobs>, workerId: string, now: Date, prefer?: { type: "weekly" | "blog"; autopost?: boolean }): Promise<{ ok: boolean; jobId: string } | null> {
  const job = await claimJob(collection, workerId, now, prefer);
  if (job === null) {
    return null;
  }
  const outcome = job.type === "weekly"
    ? await runWeeklyPost(db, loadEnv(), now)
    : job.type === "crawl" && typeof job.payload.runId === "string"
      ? await executeCrawl(db, job.jobId, loadEnv(), now)
      : job.type === "blog" || job.type === "new_page"
        ? await contentJob(db, job.payload.draftId, isAutopost(job.payload), now)
        : runJob(job);
  await finishJob(collection, job, now, outcome);
  return { ok: outcome.ok, jobId: job.jobId };
}
