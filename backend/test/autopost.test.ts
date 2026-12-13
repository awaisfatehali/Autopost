import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import test from "node:test";

import { enqueueDueBlog, isAutopost, publishAutopost } from "../src/content/autopost";
import type { AppEnv } from "../src/env";
import { resolveBlogDate } from "../src/social/clock";
import { blogSlot, defaultSettings, nextBlogDate, scheduleBlog, settingsBody, withAutopost } from "../src/settings/schema";
import { writeSettings } from "../src/store";

const monday = new Date("2026-12-07T03:00:00.000Z");
const clock = { enabled: true, day: "monday" as const, time: "08:00", on: "2026-12-07" };

test("a Monday at 08:00 in Karachi is due and Tuesday is not", () => {
  const due = blogSlot(clock, "Asia/Karachi", monday);
  assert.equal(due.due, true);
  if (due.due) {
    assert.equal(due.slot, "2026-12-07");
  }
  assert.equal(blogSlot(clock, "Asia/Karachi", new Date("2026-12-07T02:59:00.000Z")).due, false);
  assert.equal(blogSlot(clock, "Asia/Karachi", new Date("2026-12-08T03:00:00.000Z")).due, false);
  assert.equal(blogSlot(clock, "Asia/Karachi", new Date("2026-12-14T03:00:00.000Z")).due, false);
  assert.equal(blogSlot({ ...clock, enabled: false }, "Asia/Karachi", monday).due, false);
  assert.equal(blogSlot({ ...clock, on: null }, "Asia/Karachi", monday).due, false);
  assert.equal(nextBlogDate("thursday", "16:00", "Asia/Karachi", new Date("2026-12-03T11:10:00.000Z")), "2026-12-10");
  assert.equal(nextBlogDate("thursday", "18:00", "Asia/Karachi", new Date("2026-12-03T10:00:00.000Z")), "2026-12-03");
  assert.equal(resolveBlogDate("2026-12-20", "14:15", "Asia/Karachi", new Date("2026-12-13T17:18:00.000Z")), "2026-12-20");
  assert.equal(resolveBlogDate("2026-12-13", "14:15", "Asia/Karachi", new Date("2026-12-13T17:18:00.000Z")), "2026-12-14");
  assert.equal(resolveBlogDate("2026-12-13", "23:30", "Asia/Karachi", new Date("2026-12-13T17:18:00.000Z")), "2026-12-13");
  const base = defaultSettings({ fast: "fast", writer: "writer", research: "research" }, false);
  const chosen = scheduleBlog({ ...base, autopost: { ...base.autopost, blog: { enabled: true, day: "sunday", time: "14:15", on: "2026-12-16" } } }, new Date("2026-12-13T17:18:00.000Z"));
  assert.equal(chosen.autopost.blog.on, "2026-12-16");
  assert.equal(chosen.autopost.blog.day, "wednesday");
});

test("social times must match the daily count", () => {
  const base = defaultSettings({ fast: "fast", writer: "writer", research: "research" }, false);
  const short = settingsBody.safeParse({ ...base, autopost: { ...base.autopost, social: { enabled: true, postsPerDay: 2, times: ["09:00"] } } });
  const same = settingsBody.safeParse({ ...base, autopost: { ...base.autopost, social: { enabled: true, postsPerDay: 2, times: ["09:00", "09:00"] } } });
  assert.equal(short.success, false);
  assert.equal(same.success, false);
});

test("a saved document without autopost gains defaults", () => {
  const base = defaultSettings({ fast: "fast", writer: "writer", research: "research" }, false);
  const { autopost: _drop, ...rest } = base;
  const filled = withAutopost(rest as typeof base);
  assert.equal(filled.autopost.blog.enabled, false);
  assert.deepEqual(filled.autopost.social.times, ["12:00"]);
});

test("social on does not enqueue a blog, a slot enqueues once, and a blocked draft is not published", { timeout: 120_000 }, async () => {
  const server = await MongoMemoryServer.create();
  const client = new MongoClient(server.getUri());
  await client.connect();
  const db = client.db();
  const base = defaultSettings({ fast: "fast", writer: "writer", research: "research" }, false);
  await writeSettings(db, {
    ...base,
    autopost: { ...base.autopost, blog: { ...base.autopost.blog, enabled: false }, social: { enabled: true, postsPerDay: 1, times: ["12:00"], starts: [] } },
  });
  assert.equal(await enqueueDueBlog(db, monday), null);
  assert.equal(await db.collection("jobs").countDocuments({ type: "weekly" }), 0);

  await writeSettings(db, { ...base, autopost: { ...base.autopost, blog: { enabled: true, day: "monday", time: "08:00", on: "2026-12-07" } } });
  assert.equal(typeof await enqueueDueBlog(db, monday), "string");
  assert.equal(await enqueueDueBlog(db, monday), null);
  assert.equal(await db.collection("jobs").countDocuments({ type: "weekly" }), 1);

  await db.collection("content_drafts").insertOne({
    draftId: "draft-1",
    checks: [{ id: "thin", ok: false, blocking: true, message: "This post needs at least 600 words and four sections that explain the topic." }],
    claims: [{ text: "12%", kind: "number", confirmed: false }],
  });
  const posted = await publishAutopost(db, {} as AppEnv, "draft-1", monday);
  assert.equal(posted.ok, false);
  if (!posted.ok) {
    assert.match(posted.error, /600 words/);
  }
  assert.equal(await db.collection("fix_jobs").countDocuments(), 0);
  assert.equal(isAutopost({}), false);
  assert.equal(isAutopost({ autopost: true }), true);

  await client.close();
  await server.stop();
});
