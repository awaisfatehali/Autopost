import assert from "node:assert/strict";
import test from "node:test";

import { parseRobots, readSitemapDocument } from "../src/index";

test("robots.txt allows a specific path and can block the whole site", () => {
  const blocked = parseRobots("User-agent: *\nDisallow: /\n");
  assert.equal(blocked.blocksSite, true);
  assert.equal(blocked.allows("/about"), false);
  const mixed = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/open\nSitemap: https://example.com/sitemap.xml\n");
  assert.equal(mixed.allows("/private/open"), true);
  assert.equal(mixed.allows("/private/other"), false);
  assert.equal(mixed.allows("/about"), true);
  assert.deepEqual(mixed.sitemaps, ["https://example.com/sitemap.xml"]);
  assert.equal(parseRobots("this is not robots").allows("/"), true);
  const delayed = parseRobots("User-agent: *\nCrawl-delay: 2\n");
  assert.equal(delayed.crawlDelayMs, 2000);
  assert.equal(parseRobots("User-agent: *\nCrawl-delay: 30\n").crawlDelayMs, 5000);
});

test("sitemap indexes and malformed files are read safely", () => {
  const index = readSitemapDocument("<sitemapindex><sitemap><loc>https://example.com/a.xml</loc></sitemap></sitemapindex>");
  assert.equal(index.kind, "index");
  assert.deepEqual(index.locs, ["https://example.com/a.xml"]);
  const set = readSitemapDocument("<urlset><url><loc>https://example.com/a?x=1&amp;y=2</loc></url></urlset>");
  assert.equal(set.kind, "urlset");
  assert.equal(set.locs[0], "https://example.com/a?x=1&y=2");
  const broken = readSitemapDocument("not xml");
  assert.equal(broken.kind, "urlset");
  assert.deepEqual(broken.locs, []);
});
