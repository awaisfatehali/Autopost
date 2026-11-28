import assert from "node:assert/strict";
import test from "node:test";

import { createProfileBody, profileFields, validationFailure } from "../src/profile/schema";
import { applyProfileUpdate, changeTarget, createProfile, previousForComparison } from "../src/profile/target";
import { sniffImage } from "../src/profile/logo";

const fields = {
  businessName: "Bucks County",
  brandColors: { primary: "#0f1b2d", secondary: "#c2410c" },
  services: ["Home valuation"],
  locations: ["Doylestown"],
  serviceAreas: ["Bucks County"],
  targetCustomers: "Home owners",
  toneOfVoice: "Plain and calm",
  allowedFacts: ["The office is in Bucks County."],
  topicsToAvoid: ["Guaranteed sale prices"],
  competitorUrls: ["https://example.com/competitor"],
  sourceUrls: ["https://example.com/source"],
  callToAction: "Request a valuation",
  disclaimers: "Estimates are not appraisals.",
  socialHandles: [{ platform: "facebook" as const, handle: "bucks", profileUrl: "https://facebook.com/bucks" }],
};

const target = {
  siteUrl: "https://buckscountyhomevaluenow.com",
  repoOwner: "bucks",
  repoName: "site",
  defaultBranch: "main",
  contentRoot: "",
  installationId: "42",
};

test("a rejected profile names the field", () => {
  const parsed = createProfileBody.safeParse({ ...fields, ...target, brandColors: { primary: "blue", secondary: "#c2410c" }, serviceAreas: ["x".repeat(161)] });
  assert.equal(parsed.success, false);
  if (parsed.success) {
    return;
  }
  const failure = validationFailure(parsed.error);
  assert.match(failure.message, /^Primary color: Use a color like #0f1b2d\./);
  assert.match(failure.message, /Service areas: String must contain at most 160 character\(s\)/);
  assert.equal(failure.fieldErrors["brandColors.primary"], "Use a color like #0f1b2d.");
  assert.equal(failure.fieldErrors["serviceAreas.0"], "String must contain at most 160 character(s)");
});

test("profile validation accepts http(s) and rejects other URLs", () => {
  assert.equal(profileFields.safeParse(fields).success, true);
  assert.equal(createProfileBody.safeParse({ ...fields, ...target, competitorUrls: ["javascript:alert(1)"] }).success, false);
  assert.equal(createProfileBody.safeParse({ ...fields, ...target, siteUrl: "ftp://files.example/site" }).success, false);
});

test("a normal save cannot change the target", () => {
  const created = createProfile(fields, target, new Date("2026-11-01T00:00:00Z"));
  const saved = applyProfileUpdate(created, { ...fields, businessName: "Updated" }, new Date("2026-11-02T00:00:00Z"));
  assert.equal(saved.businessName, "Updated");
  assert.equal(saved.targetId, created.targetId);
  assert.equal(saved.siteUrl, created.siteUrl);
});

test("change target requires the host and comparison never mixes sites", () => {
  const created = createProfile(fields, target, new Date("2026-11-01T00:00:00Z"));
  const rejected = changeTarget(created, { ...target, siteUrl: "https://other.example" }, "buckscountyhomevaluenow.com", new Date("2026-11-02T00:00:00Z"));
  assert.equal(rejected.ok, false);
  const unchanged = changeTarget(created, target, "buckscountyhomevaluenow.com", new Date("2026-11-02T00:00:00Z"));
  assert.equal(unchanged.ok, false);
  const changed = changeTarget(created, { ...target, siteUrl: "https://other.example" }, "other.example", new Date("2026-11-02T00:00:00Z"));
  assert.equal(changed.ok, true);
  if (!changed.ok) {
    return;
  }
  assert.notEqual(changed.profile.targetId, created.targetId);
  const current = { targetId: changed.profile.targetId, finishedAt: "2026-11-03T00:00:00Z" };
  const previous = previousForComparison(current, [
    { targetId: created.targetId, finishedAt: "2026-11-02T00:00:00Z", host: "buckscountyhomevaluenow.com" },
    { targetId: changed.profile.targetId, finishedAt: "2026-11-02T12:00:00Z", host: "other.example" },
  ]);
  assert.equal(previous?.host, "other.example");
  const mixed = previousForComparison(current, [
    { targetId: created.targetId, finishedAt: "2026-11-02T00:00:00Z", host: "buckscountyhomevaluenow.com" },
  ]);
  assert.equal(mixed, null);
});

test("logo bytes must be a PNG, JPEG, or WebP", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]);
  const text = new TextEncoder().encode("<svg></svg>padding");
  assert.equal(sniffImage(png), "image/png");
  assert.equal(sniffImage(text), null);
});
