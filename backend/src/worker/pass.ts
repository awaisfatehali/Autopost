import type { Db } from "mongodb";

import { runContentJob } from "../content/service";
import { failStaleCrawls, executeCrawl } from "../crawl/job";
import { pollOpenFixes } from "../fix/service";
import { recoverStale, claimJob, finishJob } from "../jobs/claim";
import { runJob } from "../jobs/run";
import { loadEnv } from "../env";
import { jobs } from "../store";
import { schedulerDecision } from "../settings/schema";

let lastFixPoll = 0;

async function contentJob(db: Db, draftId: unknown, now: Date): Promise<{ ok: true; progress: { percent: number; message: string } } | { ok: false; error: string }> {
  if (typeof draftId !== "string") {
    return { ok: false, error: "That draft was not found." };
  }
  try {
    const result = await runContentJob(db, loadEnv(), draftId, now);
    return result.ok ? { ok: true, progress: { percent: 100, message: "The draft is ready to review." } } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "The draft could not be written." };
  }
}

export async function workerPass(db: Db, workerId: string, now: Date, staleMs = 120_000): Promise<string | null> {
  const decision = schedulerDecision();
  void decision.run;
  await failStaleCrawls(db, now, staleMs);
  if (now.getTime() - lastFixPoll >= 5 * 60 * 1000) {
    lastFixPoll = now.getTime();
    try {
      await pollOpenFixes(db, loadEnv(), now);
    } catch {
      // A pass with no server environment still claims jobs. The worker process loads the environment before this loop.
    }
  }
  const collection = jobs(db);
  await recoverStale(collection, now, staleMs);
  const job = await claimJob(collection, workerId, now);
  if (job === null) {
    return null;
  }
  const outcome = job.type === "crawl" && typeof job.payload.runId === "string"
    ? await executeCrawl(db, job.jobId, loadEnv(), now)
    : job.type === "blog" || job.type === "new_page"
      ? await contentJob(db, job.payload.draftId, now)
      : runJob(job);
  await finishJob(collection, job, now, outcome);
  return job.jobId;
}
