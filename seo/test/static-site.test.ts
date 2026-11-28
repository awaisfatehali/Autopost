import assert from "node:assert/strict";
import test from "node:test";

import { auditPages, extractHtml, foldKey, readPageSpeed, type AuditedPage } from "../src/index";

const files = { robots: true, sitemap: true, llms: true, sitemapUrls: [] as string[] };

test("static HTML checks cover empty tags, thin copy, language links, and script-only text", () => {
  const page = htmlPage("https://example.com/sellers", [
    "<html lang='en'><head>",
    "<title></title>",
    "<meta name='description' content=''>",
    "<link rel='canonical' href='https://example.com/missing'>",
    "<link rel='alternate' hreflang='english' href='https://example.com/en'>",
    "<link rel='alternate' hreflang='en' href='https://example.com/other'>",
    "</head><body>",
    "<h1>One</h1><h1>Two</h1>",
    "<a href='https://example.com/next'></a>",
    "<a href='https://example.com/guide'>Click here</a>",
    "<p>Short.</p>",
    "</body></html>",
  ].join(""));
  page.depth = 4;
  const missing = htmlPage("https://example.com/missing", "<html lang='en'><head><title>Missing</title></head><body><h1>Missing</h1></body></html>");
  missing.status = 404;
  const findings = auditPages([page, missing], files);
  for (const id of ["title.empty", "description.empty", "heading.multiple-h1", "canonical.points-to-error", "content.thin", "page.deep", "link.empty-anchor", "hreflang.invalid-code", "hreflang.missing-self"]) {
    assert.equal(findings.some((finding) => finding.ruleId === id), true, id);
  }
  const scripted = htmlPage("https://example.com/", "<html lang='en'><head><title>Home value estimate for this town</title></head><body><h1>Estimate</h1><p>Enough words to clear the thin-page rule.</p></body></html>");
  scripted.beforeScript = { wordCount: 2, title: null, h1: null, links: 0 };
  scripted.extract = extractHtml(`${scriptedHtml()}`, "https://example.com/");
  const rendered = auditPages([scripted], files);
  assert.equal(rendered.some((finding) => finding.ruleId === "render.title-js-only"), true);
  assert.equal(rendered.some((finding) => finding.ruleId === "render.links-js-only"), true);
});

test("PageSpeed JSON becomes the mobile metrics", () => {
  const metrics = readPageSpeed({
    lighthouseResult: {
      categories: { performance: { score: 0.42 } },
      audits: {
        "largest-contentful-paint": { numericValue: 5100 },
        "interaction-to-next-paint": { numericValue: 80 },
        "cumulative-layout-shift": { numericValue: 0.4 },
        "total-blocking-time": { numericValue: 100 },
      },
    },
  });
  assert.equal(metrics?.performance, 42);
  assert.equal(metrics?.lcpMs, 5100);
  const page = htmlPage("https://example.com/", "<html lang='en'><head><title>Home value estimate for this town and county</title><meta name='description' content='A plain explanation of what this page covers for home owners in the county.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='https://example.com/'></head><body><h1>Home</h1></body></html>");
  page.pagespeed = metrics;
  const findings = auditPages([page], files);
  assert.equal(findings.some((finding) => finding.ruleId === "pagespeed.lcp-poor"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "pagespeed.cls-poor"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "pagespeed.performance-poor"), true);
});

function scriptedHtml(): string {
  const words = Array.from({ length: 320 }, () => "word").join(" ");
  return `<html lang='en'><head><title>Home value estimate for this town</title><meta name='description' content='A plain explanation of what this page covers for home owners in the county.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='https://example.com/'></head><body><h1>Estimate</h1><a href='https://example.com/contact'>Request an estimate</a><p>${words}</p></body></html>`;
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
