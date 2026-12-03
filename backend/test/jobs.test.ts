import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import test from "node:test";

import { backoffMs } from "../src/jobs/model";
import { claimJob } from "../src/jobs/claim";
import { insertJob, jobs, listJobs } from "../src/store";
import { workerPass } from "../src/worker/pass";
import { blogSlot } from "../src/settings/schema";

test("backoff grows and a disabled blog clock does not run", () => {
  assert.equal(backoffMs(1), 30_000);
  assert.ok(backoffMs(2) > backoffMs(1));
  assert.equal(blogSlot({ enabled: false, day: "monday", time: "08:00", on: null }, "Asia/Karachi", new Date("2026-12-07T03:00:00.000Z")).due, false);
});

test("a worker claims one job, retries, and recovers a stale lock", { timeout: 120_000 }, async () => {
  const server = await MongoMemoryServer.create();
  const client = new MongoClient(server.getUri());
  await client.connect();
  const db = client.db();
  const now = new Date("2026-11-22T12:00:00Z");
  const job = await insertJob(db, "noop", "target-a", { failTimes: 1 }, now);
  const first = await workerPass(db, "worker-a", now);
  assert.equal(first, job.jobId);
  const waiting = await listJobs(db);
  assert.equal(waiting[0]?.status, "queued");
  assert.equal(await workerPass(db, "worker-a", now), null);
  const second = await workerPass(db, "worker-a", new Date(now.getTime() + backoffMs(1) + 1000));
  assert.equal(second, job.jobId);
  const done = await listJobs(db);
  assert.equal(done[0]?.status, "succeeded");
  assert.equal(done[0]?.progress.percent, 100);

  const staleId = "stale-job";
  await db.collection("jobs").insertOne({
    jobId: staleId,
    type: "noop",
    status: "running",
    targetId: "target-a",
    attempts: 1,
    maxAttempts: 3,
    runAt: now,
    lockedAt: new Date(now.getTime() - 10 * 60 * 1000),
    lockedBy: "old-worker",
    progress: { percent: 10, message: "Stuck." },
    lastError: null,
    payload: {},
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
  });
  await workerPass(db, "worker-b", now);
  const stale = await db.collection("jobs").findOne({ jobId: staleId });
  assert.equal(stale?.status, "succeeded");

  const blocked = await insertJob(db, "crawl", "target-a", {}, now);
  await workerPass(db, "worker-c", now);
  const failed = await db.collection("jobs").findOne({ jobId: blocked.jobId });
  assert.equal(failed?.status, "failed");
  assert.equal(failed?.lastError, "NOT_IN_THIS_PHASE");

  const raceAt = new Date("2026-11-22T15:00:00Z");
  const race = await insertJob(db, "noop", "target-a", {}, raceAt);
  const [left, right] = await Promise.all([
    claimJob(jobs(db), "left", raceAt),
    claimJob(jobs(db), "right", raceAt),
  ]);
  assert.equal([left, right].filter((item) => item?.jobId === race.jobId).length, 1);

  await client.close();
  await server.stop();
});
