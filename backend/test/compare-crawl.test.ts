import assert from "node:assert/strict";
import test from "node:test";

import { compareFindings, foldKey } from "../../seo/src/index";
import { previousForComparison } from "../src/profile/target";

test("comparison covers baseline, new, fixed, unchanged, not rechecked, and aliases", () => {
  const blog = foldKey("https://example.com/blog/index.html");
  const about = foldKey("https://example.com/about");
  assert.equal(compareFindings({ previous: null, current: [{ ruleId: "title.missing", foldKey: blog }], crawledKeys: new Set([blog]), previousFinishedAt: null }).baseline, true);
  const result = compareFindings({
    previous: [
      { ruleId: "title.missing", foldKey: blog },
      { ruleId: "description.missing", foldKey: about },
      { ruleId: "heading.missing-h1", foldKey: foldKey("https://example.com/old") },
    ],
    current: [
      { ruleId: "title.missing", foldKey: foldKey("https://www.example.com/blog") },
      { ruleId: "image.alt-missing", foldKey: about },
    ],
    crawledKeys: new Set([blog, about]),
    previousFinishedAt: "2026-11-01T00:00:00.000Z",
  });
  assert.equal(result.baseline, false);
  assert.equal(result.unchanged, 1);
  assert.equal(result.fixed.length, 1);
  assert.equal(result.fixed[0]?.ruleId, "description.missing");
  assert.equal(result.notRechecked.length, 1);
  assert.equal(result.notRechecked[0]?.ruleId, "heading.missing-h1");
  assert.equal(result.fresh.length, 1);
  assert.equal(result.previousFinishedAt, "2026-11-01T00:00:00.000Z");
});

test("a different target is not a previous crawl", () => {
  const previous = previousForComparison(
    { targetId: "new", finishedAt: "2026-11-02T00:00:00.000Z" },
    [{ targetId: "old", finishedAt: "2026-11-01T00:00:00.000Z" }],
  );
  assert.equal(previous, null);
});
