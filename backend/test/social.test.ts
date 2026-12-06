import assert from "node:assert/strict";
import test from "node:test";

import { captionOk, holdForWorker, publishAllowed } from "../src/social/caption";
import { dueSlotKeys, zonedInstant } from "../src/social/clock";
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

test("a chosen clock time is read in the profile time zone", () => {
  const instant = zonedInstant("2026-12-07", "08:00", "Asia/Karachi");
  assert.equal(instant?.toISOString(), "2026-12-07T03:00:00.000Z");
  assert.equal(zonedInstant("2026-12-07", "8:00", "Asia/Karachi"), null);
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

test("a Page token expiry and Page Publishing Authorization are stated plainly", () => {
  assert.equal(outcomeMessage({ code: 190, message: "Error validating access token" }).reconnect, true);
  assert.match(outcomeMessage({ code: 190, message: "token" }).message, /Connect the Page again/);
  const authorization = outcomeMessage({ code: 10, message: "Requires Page Publishing Authorization" });
  assert.match(authorization.message, /Page Publishing Authorization/);
  assert.equal(authorization.reconnect, false);
});
