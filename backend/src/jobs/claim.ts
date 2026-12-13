import type { Collection } from "mongodb";

import { feedbackEntry } from "../feedback/catalog";
import { backoffMs, type JobRecord } from "./model";

type JobDoc = JobRecord & { _id?: string };

export async function recoverStale(jobs: Collection<JobDoc>, now: Date, staleMs: number): Promise<number> {
  const result = await jobs.updateMany(
    { status: "running", lockedAt: { $lte: new Date(now.getTime() - staleMs) } },
    { $set: { status: "queued", lockedAt: null, lockedBy: null, runAt: now, updatedAt: now } },
  );
  return result.modifiedCount;
}

export async function claimJob(jobs: Collection<JobDoc>, workerId: string, now: Date, prefer?: { type: JobRecord["type"]; autopost?: boolean }): Promise<JobRecord | null> {
  const claimed = await jobs.findOneAndUpdate(
    { status: "queued", runAt: { $lte: now }, ...(prefer === undefined ? {} : { type: prefer.type }), ...(prefer?.autopost === true ? { "payload.autopost": true } : {}) },
    { $set: { status: "running", lockedAt: now, lockedBy: workerId, updatedAt: now }, $inc: { attempts: 1 } },
    { sort: { runAt: 1, createdAt: 1 }, returnDocument: "after" },
  );
  return claimed;
}

export async function finishJob(jobs: Collection<JobDoc>, job: JobRecord, now: Date, outcome: { ok: true; progress: JobRecord["progress"] } | { ok: false; error: string }): Promise<void> {
  if (outcome.ok) {
    await jobs.updateOne({ jobId: job.jobId }, {
      $set: { status: "succeeded", progress: outcome.progress, lastError: null, lockedAt: null, lockedBy: null, finishedAt: now, updatedAt: now },
    });
    return;
  }
  const retry = job.attempts < job.maxAttempts;
  await jobs.updateOne({ jobId: job.jobId }, {
    $set: retry
      ? { status: "queued", lastError: outcome.error, lockedAt: null, lockedBy: null, runAt: new Date(now.getTime() + backoffMs(job.attempts)), updatedAt: now }
      : { status: "failed", reasonCode: "job_failed", lastError: feedbackEntry("job_failed").message, lockedAt: null, lockedBy: null, finishedAt: now, updatedAt: now },
  });
}
