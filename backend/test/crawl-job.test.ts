import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import test from "node:test";

import { crawlSite, DEFAULT_LIMITS, type RawResponse } from "../../seo/src/index";
import { failStaleCrawls, startCrawl } from "../src/crawl/job";
import { createProfile } from "../src/profile/target";
import { insertJob, jobs, writeProfile } from "../src/store";

const limits = { ...DEFAULT_LIMITS, delayMs: 0, pageCap: 5, jobTimeoutMs: 10_000 };

test("a crawl reports progress, the page cap, cancel, and timeout", async () => {
  const pages = new Map<string, string>([
    ["/", "<html><head><title>Home</title></head><body><a href='/a'>A</a><a href='/b'>B</a></body></html>"],
    ["/a", "<html><head><title>A</title></head><body>A</body></html>"],
    ["/b", "<html><head><title>B</title></head><body>B</body></html>"],
  ]);
  const request = async (url: URL): Promise<RawResponse> => ({
    status: pages.has(url.pathname) ? 200 : 404,
    headers: { "content-type": url.pathname.endsWith(".txt") || url.pathname.endsWith(".xml") ? "text/plain" : "text/html" },
    body: new TextEncoder().encode(pages.get(url.pathname) ?? ""),
  });
  let checked = 0;
  const capped = await crawlSite({
    siteUrl: "http://8.8.8.8/",
    limits: { ...limits, pageCap: 1 },
    ignoreRobots: true,
    allowLoopback: false,
    previous: null,
    request,
    lookup: async () => ["8.8.8.8"],
    onProgress: (count) => {
      checked = count;
    },
  });
  assert.equal(capped.stopReason, "page_limit");
  assert.equal(capped.pages.length, 1);
  assert.equal(checked, 1);
  let stop = false;
  const cancelled = await crawlSite({
    siteUrl: "http://8.8.8.8/",
    limits,
    ignoreRobots: true,
    allowLoopback: false,
    previous: null,
    request,
    lookup: async () => ["8.8.8.8"],
    shouldStop: () => {
      const current = stop;
      stop = true;
      return current;
    },
  });
  assert.equal(cancelled.stopReason, "cancelled");
  const timed = await crawlSite({
    siteUrl: "http://8.8.8.8/",
    limits: { ...limits, jobTimeoutMs: 1_000 },
    ignoreRobots: true,
    allowLoopback: false,
    previous: null,
    request,
    lookup: async () => ["8.8.8.8"],
    clock: (() => {
      let ticks = 0;
      return () => {
        ticks += 1;
        return ticks === 1 ? 0 : 10_000;
      };
    })(),
  });
  assert.equal(timed.stopReason, "timeout");
});

test("robots.txt can stop the crawl, and only one crawl is queued", { timeout: 120_000 }, async () => {
  const blocked = await crawlSite({
    siteUrl: "http://8.8.8.8/",
    limits,
    ignoreRobots: false,
    allowLoopback: false,
    previous: null,
    lookup: async () => ["8.8.8.8"],
    request: async (url) => ({
      status: 200,
      headers: { "content-type": "text/plain" },
      body: new TextEncoder().encode(url.pathname === "/robots.txt" ? "User-agent: *\nDisallow: /\n" : "page"),
    }),
  });
  assert.equal(blocked.stopReason, "robots");
  assert.equal(blocked.message, "Your robots.txt blocks crawlers, so no pages could be checked.");
  const server = await MongoMemoryServer.create();
  const client = new MongoClient(server.getUri());
  await client.connect();
  const db = client.db();
  const profile = createProfile(fields(), target(), new Date());
  await writeProfile(db, profile);
  const first = await startCrawl(db, profile, "admin@example.com", new Date());
  const second = await startCrawl(db, profile, "admin@example.com", new Date());
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  const now = new Date("2026-11-22T12:00:00Z");
  const stale = await insertJob(db, "crawl", profile.targetId, { runId: "stale-run" }, now);
  await jobs(db).updateOne({ jobId: stale.jobId }, { $set: { status: "running", lockedAt: new Date(now.getTime() - 500_000) } });
  await db.collection("crawl_runs").insertOne({ runId: "stale-run", status: "running", targetId: profile.targetId });
  await failStaleCrawls(db, now, 120_000);
  const failed = await jobs(db).findOne({ jobId: stale.jobId });
  assert.equal(failed?.status, "failed");
  await client.close();
  await server.stop();
});

test("a local fixture site is crawled with aliases, a broken link, and site files", async () => {
  const site = await fixture();
  try {
    const result = await crawlSite({
      siteUrl: site.url,
      limits: { ...limits, pageCap: 20 },
      ignoreRobots: false,
      allowLoopback: true,
      previous: null,
    });
    assert.equal(result.files.llms, true);
    assert.equal(result.files.sitemap, true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "description.missing"), true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "title.duplicate"), true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "link.broken"), true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "indexability.noindex"), true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "structured-data.invalid"), true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "url.alias"), true);
    assert.equal(result.findings.some((finding) => finding.ruleId === "image.oversized"), true);
    assert.ok(result.counts.addresses >= result.counts.pages);
  } finally {
    await site.close();
  }
});

function fields() {
  return {
    businessName: "Bucks",
    brandColors: { primary: "#0f1b2d", secondary: "#c2410c" },
    services: ["Valuation"],
    locations: ["Doylestown"],
    serviceAreas: ["Bucks"],
    targetCustomers: "Owners",
    toneOfVoice: "Plain",
    allowedFacts: ["Local"],
    topicsToAvoid: ["Prices"],
    competitorUrls: ["https://example.com/c"],
    sourceUrls: ["https://example.com/s"],
    callToAction: "Call",
    disclaimers: "Not an appraisal.",
    socialHandles: [{ platform: "facebook" as const, handle: "bucks", profileUrl: "https://facebook.com/bucks" }],
  };
}

function target() {
  return { siteUrl: "https://example.com", repoOwner: "bucks", repoName: "site", defaultBranch: "main", contentRoot: "", installationId: "" };
}

function fixture(): Promise<{ url: string; close: () => Promise<void> }> {
  const big = Buffer.alloc(600_000, 1);
  const pages: Record<string, { type: string; body: Buffer | string }> = {
    "/robots.txt": { type: "text/plain", body: "User-agent: *\nSitemap: /sitemap.xml\n" },
    "/sitemap.xml": { type: "application/xml", body: "<urlset><url><loc>PATH/orphan</loc></url><url><loc>PATH/</loc></url></urlset>" },
    "/llms.txt": { type: "text/plain", body: "This site explains home values." },
    "/": { type: "text/html", body: "<html lang='en'><head><title>Home</title><meta name='viewport' content='width=device-width'></head><body><h1>Home</h1><a href='/blog'>Blog</a><a href='/blog/index.html'>Index</a><a href='/missing'>Missing</a><a href='/copy'>Copy</a><a href='/other'>Other</a><a href='/noindex'>Hidden</a><a href='/data'>Data</a><img alt='Big' src='/big.jpg'></body></html>" },
    "/blog": { type: "text/html", body: "<html lang='en'><head><title>Blog</title><meta name='description' content='Notes from the field that are long enough to be a real description.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='PATH/blog'></head><body><h1>Blog</h1></body></html>" },
    "/blog/index.html": { type: "text/html", body: "<html lang='en'><head><title>Blog</title><meta name='description' content='Notes from the field that are long enough to be a real description.'><meta name='viewport' content='width=device-width'><link rel='canonical' href='PATH/blog'></head><body><h1>Blog</h1></body></html>" },
    "/copy": { type: "text/html", body: "<html lang='en'><head><title>Shared title</title><meta name='description' content='One description that is long enough for the length check on this page.'><meta name='viewport' content='width=device-width'></head><body><h1>Shared</h1></body></html>" },
    "/other": { type: "text/html", body: "<html lang='en'><head><title>Shared title</title><meta name='description' content='Another description that is also long enough and belongs to a different page.'><meta name='viewport' content='width=device-width'></head><body><h1>Other</h1></body></html>" },
    "/noindex": { type: "text/html", body: "<html lang='en'><head><title>Hidden page title</title><meta name='robots' content='noindex'><meta name='description' content='A hidden page with a description that is long enough to pass the length check.'><meta name='viewport' content='width=device-width'></head><body><h1>Hidden</h1></body></html>" },
    "/data": { type: "text/html", body: "<html lang='en'><head><title>Data page title</title><meta name='description' content='A page whose structured data block is intentionally not valid JSON at all.'><meta name='viewport' content='width=device-width'><script type='application/ld+json'>{nope}</script></head><body><h1>Data</h1></body></html>" },
    "/big.jpg": { type: "image/jpeg", body: big },
    "/orphan": { type: "text/html", body: "<html lang='en'><head><title>Orphan page title</title><meta name='description' content='This page is listed in the sitemap and is not linked from the other pages.'><meta name='viewport' content='width=device-width'></head><body><h1>Orphan</h1></body></html>" },
  };
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0] ?? "/";
    const file = pages[path];
    if (file === undefined) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("missing");
      return;
    }
    const body = typeof file.body === "string" ? file.body.replaceAll("PATH", `http://127.0.0.1:${(server.address() as AddressInfo).port}`) : file.body;
    res.writeHead(200, { "content-type": file.type, "content-length": Buffer.byteLength(body) });
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ url: `http://127.0.0.1:${port}/`, close: () => new Promise((done) => server.close(() => done())) });
    });
  });
}
