import type { Db } from "mongodb";

import type { AppEnv } from "../env";
import { approveFix, mergeFix, publishFix } from "../fix/service";
import { contentHash } from "../fix/state";
import { insertJob, jobs, readProfile, readSettings } from "../store";
import { blogSlot, withAutopost } from "../settings/schema";
import type { ContentDraft } from "./draft";
import { draftHash } from "./draft";
import { publishContent, queueDraft, suggestTopics } from "./service";

const drafts = (db: Db) => db.collection<ContentDraft>("content_drafts");

export function isAutopost(payload: Record<string, unknown>): boolean {
  return payload.autopost === true;
}

export async function enqueueDueBlog(db: Db, now: Date): Promise<string | null> {
  const saved = await readSettings(db);
  if (saved === null) {
    return null;
  }
  const settings = withAutopost(saved);
  const decision = blogSlot(settings.autopost.blog, settings.autopost.timezone, now);
  if (!decision.due) {
    return null;
  }
  const existing = await jobs(db).findOne({ type: "weekly", "payload.slot": decision.slot });
  if (existing !== null) {
    return null;
  }
  const profile = await readProfile(db);
  const job = await insertJob(db, "weekly", profile?.targetId ?? "none", { slot: decision.slot }, now);
  return job.jobId;
}

export async function runWeeklyPost(db: Db, env: AppEnv, now: Date): Promise<{ ok: true; progress: { percent: number; message: string } } | { ok: false; error: string }> {
  const suggested = await suggestTopics(db, env, "scheduler", now);
  if (!suggested.ok) {
    return { ok: false, error: suggested.message };
  }
  const profile = await readProfile(db);
  if (profile === null) {
    return { ok: false, error: "Save the client profile first." };
  }
  const open = await drafts(db).find({ targetId: profile.targetId, kind: "blog", status: { $in: ["researching", "drafting", "ready"] } }, { projection: { topic: 1 } }).toArray();
  const taken = new Set(open.map((row) => row.topic.trim().toLowerCase()));
  const topic = suggested.topics.find((item) => !taken.has(item.trim().toLowerCase()));
  if (topic === undefined) {
    return { ok: false, error: "No unused blog topic is available this week." };
  }
  const queued = await queueDraft(db, "blog", "post", topic, now, { autopost: true });
  if (!queued.ok) {
    return { ok: false, error: queued.message };
  }
  return { ok: true, progress: { percent: 100, message: "A weekly blog is queued." } };
}

export async function publishAutopost(db: Db, env: AppEnv, draftId: string, now: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  const draft = await drafts(db).findOne({ draftId }, { projection: { _id: 0 } });
  if (draft === null) {
    return { ok: false, error: "That draft was not found." };
  }
  const blocked = draft.checks.find((check) => check.blocking && !check.ok);
  if (blocked !== undefined) {
    return { ok: false, error: blocked.message };
  }
  const claims = draft.claims.map((claim) => ({ ...claim, confirmed: true }));
  const stamped: ContentDraft = {
    ...draft,
    claims,
    reviewed: true,
    contentHash: draftHash({ ...draft, claims, reviewed: true }),
    updatedAt: now.toISOString(),
  };
  await drafts(db).replaceOne({ draftId }, stamped);
  const published = await publishContent(db, env, "scheduler", draftId, now);
  if (!published.ok) {
    return { ok: false, error: published.message };
  }
  const fix = await db.collection<{ files: { path: string; after: string }[] }>("fix_jobs").findOne({ fixId: published.fixId }, { projection: { files: 1 } });
  if (fix === null) {
    return { ok: false, error: "That fix was not found." };
  }
  const approved = await approveFix(db, "scheduler", now, published.fixId, contentHash(fix.files));
  if (!approved.ok) {
    return { ok: false, error: approved.message };
  }
  const opened = await publishFix(db, env, "scheduler", now, published.fixId);
  if (!opened.ok) {
    return { ok: false, error: opened.message };
  }
  const merged = await mergeFix(db, env, "scheduler", now, published.fixId);
  return merged.ok ? { ok: true } : { ok: false, error: merged.message };
}
