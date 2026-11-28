import { describe, expect, it } from "vitest";

import { comparisonSentence } from "./comparison";
import { fixAction, shipAction } from "./fixable";
import { reviewActions } from "./review";

describe("review changes", () => {
  it("disables Open pull request until the draft is approved", () => {
    expect(reviewActions("draft", false)).toEqual({ approveEnabled: true, openEnabled: false });
    expect(reviewActions("approved", false).openEnabled).toBe(true);
  });

  it("revokes approval when an editable field changes", () => {
    expect(reviewActions("approved", true)).toEqual({ approveEnabled: true, openEnabled: false });
  });
});

describe("Fixes tab", () => {
  it("sends a crawl fix to GitHub in one click and leaves manual findings alone", () => {
    expect(shipAction("viewport.missing", null, true)).toEqual({ kind: "ship", label: "Accept and merge" });
    expect(shipAction("viewport.missing", "pr_open", true).kind).toBe("done");
    expect(shipAction("heading.missing-h1", null, true).kind).toBe("manual");
    expect(shipAction("content.thin", null, true).kind).toBe("ship");
    expect(shipAction("file.sitemap-missing", null, true).kind).toBe("ship");
    expect(shipAction("image.alt-missing", null, true).kind).toBe("ship");
    expect(shipAction("title.missing", null, false).kind).toBe("blocked");
  });
});

describe("Fix it", () => {
  it("offers Fix it only when a fixer exists and the scan is confirmed", () => {
    expect(fixAction("viewport.missing", true, "").label).toBe("Fix it");
    expect(fixAction("viewport.missing", false, "").label).toBe("Run and confirm the repo scan first.");
    expect(fixAction("heading.missing-h1", true, "").kind).toBe("manual");
  });
});

describe("comparison wording", () => {
  it("says this is the first crawl when there is no earlier one", () => {
    expect(comparisonSentence({ comparison: { baseline: true, previousFinishedAt: null, fixed: [], fresh: [] } })).toMatch(/first crawl/);
  });

  it("counts fixed and new findings after a later crawl", () => {
    const sentence = comparisonSentence({
      comparison: { baseline: false, previousFinishedAt: "2026-11-01T00:00:00.000Z", fixed: [{}], fresh: [{}, {}] },
    });
    expect(sentence).toMatch(/1 fixed, 2 new/);
  });
});
