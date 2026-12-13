import assert from "node:assert/strict";
import test from "node:test";

import { describeWithSite } from "../src/content/draft";
import { captionOk, headlineFrom, holdForWorker, publishAllowed, withSiteLink } from "../src/social/caption";
import { brandJpeg } from "../src/social/image";
import { dueSlotKeys, nextSocialDate, zonedInstant } from "../src/social/clock";
import { outcomeMessage } from "../src/social/messages";

const monday = new Date("2026-12-07T03:00:00.000Z");

test("a social slot is due once on that local day and a missed day stays missed", () => {
  const zone = "Asia/Karachi";
  assert.deepEqual(dueSlotKeys(["08:00"], zone, monday, new Set()), ["2026-12-07T08:00"]);
  assert.deepEqual(dueSlotKeys(["08:00"], zone, new Date("2026-12-07T02:59:00.000Z"), new Set()), []);
  assert.deepEqual(dueSlotKeys(["08:00"], zone, monday, new Set(["2026-12-07T08:00"])), []);
  const nextDay = dueSlotKeys(["08:00"], zone, new Date("2026-12-08T03:00:00.000Z"), new Set());
  assert.deepEqual(nextDay, ["2026-12-08T08:00"]);
  assert.equal(nextDay.includes("2026-12-07T08:00"), false);
});

test("a passed social time starts the next day and a later time starts today", () => {
  const zone = "Asia/Karachi";
  assert.equal(nextSocialDate("14:48", zone, new Date("2026-12-13T09:43:00.000Z")), "2026-12-13");
  assert.equal(nextSocialDate("14:48", zone, new Date("2026-12-13T17:18:00.000Z")), "2026-12-14");
  assert.deepEqual(dueSlotKeys(["14:48"], zone, new Date("2026-12-13T17:18:00.000Z"), new Set(), ["2026-12-14"]), []);
  assert.deepEqual(dueSlotKeys(["14:48"], zone, new Date("2026-12-14T09:48:00.000Z"), new Set(), ["2026-12-14"]), ["2026-12-14T14:48"]);
});

test("a chosen clock time is read in the profile time zone", () => {
  const instant = zonedInstant("2026-12-07", "08:00", "Asia/Karachi");
  assert.equal(instant?.toISOString(), "2026-12-07T03:00:00.000Z");
  assert.equal(zonedInstant("2026-12-07", "8:00", "Asia/Karachi"), null);
});

test("the published caption keeps the site link and the image headline stays short", () => {
  const caption = "Homeowners can see what shapes a Bucks County home estimate this week.";
  const linked = withSiteLink(caption, "https://buckscountyhomevaluenow.com");
  assert.equal(linked.endsWith("https://buckscountyhomevaluenow.com"), true);
  assert.equal(withSiteLink(linked, "https://buckscountyhomevaluenow.com"), linked);
  assert.equal(headlineFrom(caption, "Bucks County Home Value Now"), "Homeowners can see what shapes a Bucks County");
  const described = describeWithSite("What shapes a home estimate in Bucks County.", "https://buckscountyhomevaluenow.com");
  assert.equal(described.includes("https://buckscountyhomevaluenow.com"), true);
  assert.equal(described.length <= 160, true);
});

test("a caption keeps only numbers that were supplied", () => {
  const corpus = "Bucks County home estimate. Serving 18901.";
  assert.equal(captionOk("Homeowners in 18901 can see what shapes a Bucks County home estimate.", corpus), true);
  assert.equal(captionOk("Homes on this street sold for 450000 last month.", corpus), false);
  assert.equal(captionOk("Read more at https://example.com today.", corpus), false);
});

test("autopost pauses without a connected Page and a custom post can still be held", () => {
  assert.equal(publishAllowed({ accountStatus: "connected", source: "autopost", autopostOn: true }), true);
  assert.equal(publishAllowed({ accountStatus: "connected", source: "autopost", autopostOn: false }), false);
  assert.equal(publishAllowed({ accountStatus: "needs_reconnect", source: "custom", autopostOn: true }), false);
  assert.equal(publishAllowed({ accountStatus: "connected", source: "custom", autopostOn: false }), true);
  assert.equal(holdForWorker("later"), "scheduled");
  assert.equal(holdForWorker("now"), "publishing");
});

test("the photo keeps a headline and the client logo", async () => {
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp({ create: { width: 320, height: 400, channels: 3, background: "#2c4a3e" } }).jpeg().toBuffer();
  const logo = await sharp({ create: { width: 32, height: 32, channels: 4, background: "#c9973a" } }).png().toBuffer();
  const branded = await brandJpeg(jpeg, "Home value this week", logo);
  const meta = await sharp(branded).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 320);
  assert.equal(meta.height, 400);
  assert.equal(branded.equals(jpeg), false);
});

test("a Page token expiry and Page Publishing Authorization are stated plainly", () => {
  assert.equal(outcomeMessage({ code: 190, message: "Error validating access token" }).reconnect, true);
  assert.match(outcomeMessage({ code: 190, message: "token" }).message, /Connect the Page again/);
  const authorization = outcomeMessage({ code: 10, message: "Requires Page Publishing Authorization" });
  assert.match(authorization.message, /Page Publishing Authorization/);
  assert.equal(authorization.reconnect, false);
});
