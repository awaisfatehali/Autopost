import assert from "node:assert/strict";
import test from "node:test";

import { auditPages, clusterFolds, extractHtml, foldKey, type AuditedPage } from "../../seo/src/index";

test("four addresses fold into two pages, and a shared title stays a duplicate", () => {
  const first = [
    "https://example.com/blog",
    "https://example.com/blog/",
    "https://www.example.com/blog/index.html",
    "https://example.com/blog#section",
  ].map(foldKey);
  assert.equal(new Set(first).size, 1);
  const second = [foldKey("https://example.com/about"), foldKey("https://example.com/about?utm_source=ad")];
  assert.equal(second[0], second[1]);
  assert.notEqual(first[0], second[0]);
  const blog = page("https://example.com/blog", "<html lang='en'><head><title>Blog</title><meta name='description' content='The journal of the practice, with notes from the field.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='https://example.com/blog'></head><body><h1>Blog</h1></body></html>");
  const blogIndex = page("https://www.example.com/blog/index.html", blog.extract ? "" : "");
  blogIndex.extract = blog.extract;
  blogIndex.foldKey = foldKey(blog.finalUrl);
  const pricing = page("https://example.com/pricing", "<html lang='en'><head><title>Services</title><meta name='description' content='Pricing for the valuation service offered to home owners nearby.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='https://example.com/pricing'></head><body><h1>Pricing</h1></body></html>");
  const services = page("https://example.com/services", "<html lang='en'><head><title>Services</title><meta name='description' content='A different description for the services page that is long enough to count.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='https://example.com/services'></head><body><h1>Services</h1></body></html>");
  const folded = clusterFolds([
    { id: "a", url: blog.finalUrl, canonical: blog.extract.canonical },
    { id: "b", url: "https://www.example.com/blog/index.html", canonical: "https://example.com/blog" },
  ]);
  assert.equal(folded.get("a"), folded.get("b"));
  const findings = auditPages([blog, { ...blogIndex, foldKey: blog.foldKey }, pricing, services], { robots: true, sitemap: true, llms: true, sitemapUrls: [] });
  assert.equal(findings.some((finding) => finding.ruleId === "url.alias"), true);
  assert.equal(findings.some((finding) => finding.ruleId === "title.duplicate" && finding.foldKey === pricing.foldKey), true);
  assert.equal(findings.some((finding) => finding.ruleId === "title.duplicate" && finding.foldKey === blog.foldKey), false);
});

function page(url: string, html: string): AuditedPage {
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
    loadTimeMs: 10,
    redirectChain: [],
    redirectStatuses: [],
    extract: extractHtml(html, url),
    offHost: null,
  };
}
