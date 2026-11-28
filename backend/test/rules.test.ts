import assert from "node:assert/strict";
import test from "node:test";

import { auditPages, extractHtml, foldKey, RULES, type AuditedPage } from "../../seo/src/index";

const files = { robots: true, sitemap: true, llms: true, sitemapUrls: [] as string[] };

test("each registry rule has plain-language copy", () => {
  for (const rule of RULES) {
    assert.equal(rule.title.length > 0, true);
    assert.equal(rule.why.length > 0, true);
    assert.equal(rule.how.length > 0, true);
  }
});

test("page rules pass a complete page and fail a sparse one", () => {
  const good = auditPages([htmlPage("https://example.com/", goodHtml())], files);
  assert.equal(good.some((finding) => finding.ruleId === "title.missing"), false);
  assert.equal(good.some((finding) => finding.ruleId === "heading.missing-h1"), false);
  assert.equal(good.some((finding) => finding.ruleId === "viewport.missing"), false);
  const bad = auditPages([htmlPage("https://example.com/bad", badHtml())], files);
  for (const id of ["title.missing", "description.missing", "heading.skipped-level", "canonical.missing", "og.missing", "twitter.missing", "structured-data.invalid", "viewport.missing", "language.missing", "image.alt-missing", "indexability.noindex"]) {
    assert.equal(bad.some((finding) => finding.ruleId === id), true, id);
  }
  assert.equal(bad.find((finding) => finding.ruleId === "structured-data.invalid")?.evidence.includes("<"), false);
});

test("broken links, slow pages, oversized images, and missing site files are reported", () => {
  const home = htmlPage("https://example.com/", `${goodHtml()}<a href="https://example.com/missing">Missing</a>`);
  const missing = htmlPage("https://example.com/missing", goodHtml());
  missing.status = 404;
  const slow = htmlPage("https://example.com/slow", goodHtml());
  slow.loadTimeMs = 4000;
  slow.extract.images.push({ src: "https://example.com/big.jpg", alt: "House", bytes: 800_000 });
  const findings = auditPages([home, missing, slow], { robots: false, sitemap: false, llms: false, sitemapUrls: ["https://example.com/orphan"] });
  assert.equal(findings.some((finding) => finding.ruleId === "link.broken"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "performance.slow"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "image.oversized"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "file.llms-missing"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "file.robots-missing"), true);
});

function goodHtml(): string {
  return "<html lang='en'><head><title>Home valuation in Bucks County</title><meta name='description' content='A plain explanation of what this page covers for home owners in the county.'><meta name='viewport' content='width=device-width'><meta property='og:title' content='Home'><meta name='twitter:card' content='summary'><link rel='canonical' href='https://example.com/'><script type='application/ld+json'>{\"@type\":\"WebPage\"}</script></head><body><h1>Home</h1><img alt='Office' src='/office.jpg'></body></html>";
}

function badHtml(): string {
  return "<html><head><script type='application/ld+json'>{not json}</script><meta name='robots' content='noindex'></head><body><h1>Start</h1><h3>Skipped</h3><img src='/plain.jpg'></body></html>";
}

function htmlPage(url: string, html: string): AuditedPage {
  return {
    requestedUrl: url,
    finalUrl: url,
    foldKey: foldKey(url),
    status: 200,
    contentType: "text/html",
    html: true,
    fileKind: "page",
    depth: 0,
    via: "link",
    loadTimeMs: 20,
    redirectChain: [],
    redirectStatuses: [],
    extract: extractHtml(html, url),
    offHost: null,
  };
}
