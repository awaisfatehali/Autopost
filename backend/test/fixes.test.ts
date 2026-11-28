import assert from "node:assert/strict";
import test from "node:test";

import { failureOf, type GithubTransport } from "../src/github/http";
import { permissionsAllowWrite } from "../src/github/read";
import { branchAllowed, createGithubWrite, fixBranch } from "../src/github/write";
import { inventedClaim } from "../src/fix/facts";
import { buildPatch, closeHeadingGap, extendDescription, preferredUrl, publicSiteFile, robotsTxt, sitemapXml } from "../src/fix/fixers";
import { lineEnding } from "../src/fix/html";
import { allowedRepoPath, overCap } from "../src/fix/paths";
import { prepareFix } from "../src/fix/prepare";
import { openOrUpdate, revertFix } from "../src/fix/publish";
import { applyPullState, confirmAgainst, pollDue } from "../src/fix/status";
import { approve, contentHash, editDraft, fileHash, type FixFile, type FixJob } from "../src/fix/state";
import { auditDetails, publicFix } from "../src/fix/view";
import { mapPages, scanReady, type SiteScan } from "../src/scan/map";

const profile = { businessName: "Bucks Home Value", siteUrl: "https://example.com", allowedFacts: ["The office is in Bucks County."] };
const html = "<html>\r\n<head>\r\n  <title>Bucks Home Value</title>\r\n</head>\r\n<body>\r\n  <img src=\"/house.jpg\">\r\n</body>\r\n</html>";

test("the write client refuses the default branch and commits every file once", async () => {
  assert.equal(branchAllowed("main", "main"), "The app never writes to the default branch.");
  const calls: string[] = [];
  const transport = mock((call) => {
    calls.push(`${call.method} ${call.path}`);
    if (call.path.endsWith("/git/blobs")) return { status: 201, headers: {}, body: { sha: `blob-${calls.length}` } };
    if (call.path.endsWith("/git/trees")) return { status: 201, headers: {}, body: { sha: "tree1" } };
    if (call.path.endsWith("/git/commits")) return { status: 201, headers: {}, body: { sha: "commit1" } };
    if (call.path.includes("/git/refs/heads/")) return { status: 200, headers: {}, body: {} };
    if (call.path.endsWith("/pulls")) return { status: 201, headers: {}, body: { number: 7, html_url: "https://github.com/o/r/pull/7" } };
    if (call.path.endsWith("/labels")) return { status: 404, headers: {}, body: {} };
    return { status: 201, headers: {}, body: {} };
  });
  const write = createGithubWrite(transport);
  const refused = await write.createBranch("o", "r", "main", "main", "abc");
  assert.equal(refused.ok, false);
  const job = sampleJob();
  const opened = await openOrUpdate({
    transport,
    owner: "o",
    repo: "r",
    defaultBranch: "main",
    headSha: "head",
    treeSha: "tree",
    job,
    problem: "The Twitter card tag is missing.",
  });
  assert.equal(opened.ok, true);
  assert.equal(calls.filter((call) => call.startsWith("POST") && call.includes("/git/commits")).length, 1);
  assert.equal(calls.filter((call) => call.includes("/git/blobs")).length, 2);
  assert.equal(calls.some((call) => call.includes("/labels")), true);
  const again = await openOrUpdate({
    transport,
    owner: "o",
    repo: "r",
    defaultBranch: "main",
    headSha: "branchhead",
    treeSha: "tree2",
    job: { ...job, state: "pr_open", branch: opened.ok ? opened.pull.branch : "", pullNumber: 7, pullUrl: "https://github.com/o/r/pull/7" },
    problem: "The Twitter card tag is missing.",
  });
  assert.equal(again.ok, true);
  if (again.ok) {
    assert.equal(again.createdBranch, false);
    assert.equal(again.pull.number, 7);
  }
  assert.equal(calls.filter((call) => call === "POST /repos/o/r/git/refs").length, 1);
});

test("a failed commit deletes the half-made branch and rate limits stay plain", async () => {
  const calls: string[] = [];
  const transport = mock((call) => {
    calls.push(`${call.method} ${call.path}`);
    if (call.path.endsWith("/git/refs") && call.method === "POST") return { status: 201, headers: {}, body: {} };
    if (call.method === "GET" && call.path.includes("/git/ref/")) return { status: 200, headers: {}, body: { object: { sha: "head" } } };
    if (call.method === "DELETE") return { status: 204, headers: {}, body: {} };
    if (call.path.endsWith("/git/blobs")) return { status: 403, headers: { "x-ratelimit-remaining": "0" }, body: {} };
    return { status: 500, headers: { "x-ratelimit-remaining": "1" }, body: { token: "ghs_secret" } };
  });
  const opened = await openOrUpdate({
    transport,
    owner: "o",
    repo: "r",
    defaultBranch: "main",
    headSha: "head",
    treeSha: "tree",
    job: sampleJob(),
    problem: "Missing tag.",
  });
  assert.equal(opened.ok, false);
  if (!opened.ok) {
    assert.equal(opened.code, "rate_limited");
    assert.equal(JSON.stringify(opened).includes("ghs_secret"), false);
  }
  assert.equal(calls.some((call) => call.startsWith("DELETE")), true);
  assert.equal(failureOf({ status: 500, headers: {}, body: { authorization: "ghs_secret" } })?.message.includes("ghs"), false);
});

test("approval is revoked when the draft changes", () => {
  const job = sampleJob();
  const hash = contentHash(job.files);
  const approved = approve(job, hash);
  assert.equal("state" in approved && approved.state, "approved");
  if ("files" in approved) {
    const edited = editDraft(approved, [{ ...approved.files[0]!, after: `${approved.files[0]?.after}\n` }]);
    assert.equal(edited.state, "draft");
    assert.equal(edited.approvedHash, null);
  }
});

test("a fix is refused until the scan, mapping, and blob SHA all match", () => {
  const scan = confirmedScan();
  const page = pageFile();
  const base = { ruleId: "viewport.missing", scan, now: new Date(scan.confirmedAt ?? 0), headSha: "head", contentRoot: "", pages: [page], profile, pageText: html, permissionsOk: true };
  assert.match(prepareFix({ ...base, scan: { ...scan, status: "pending", confirmedAt: null } }).ok ? "" : (prepareFix({ ...base, scan: { ...scan, status: "pending", confirmedAt: null } }) as { reason: string }).reason, /confirm/i);
  const stale = prepareFix({ ...base, headSha: "other" });
  assert.equal(stale.ok, false);
  const unverified = prepareFix({ ...base, pages: [{ ...page, verified: false }] });
  assert.equal(unverified.ok, false);
  const mismatch = prepareFix({ ...base, pages: [{ ...page, blobSha: "changed" }] });
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) {
    assert.match(mismatch.reason, /changed since the scan/i);
  }
  const ready = prepareFix(base);
  assert.equal(ready.ok, true);
});

test("mechanical fixes add a tag once, keep CRLF, and point aliases at the preferred address", () => {
  const once = buildPatch("viewport.missing", patchInput(html));
  assert.equal(once.ok, true);
  if (once.ok) {
    assert.equal(lineEnding(once.text), "\r\n");
    assert.equal(once.text.includes("width=device-width"), true);
    const twice = buildPatch("viewport.missing", patchInput(once.text));
    assert.equal(twice.ok, false);
  }
  assert.equal(preferredUrl("https://example.com", "index.html"), "https://example.com/");
  assert.equal(preferredUrl("https://example.com", "about/index.html"), "https://example.com/about");
  const canonical = buildPatch("canonical.missing", patchInput("<html><head><title>Bucks Home Value</title></head><body></body></html>", "index.html"));
  assert.equal(canonical.ok, true);
  if (canonical.ok) {
    assert.equal(canonical.text.includes('href="https://example.com/"'), true);
    assert.equal(canonical.text.includes("index.html"), false);
  }
  const projectCanonical = buildPatch("canonical.missing", {
    ...patchInput("<html><head><title>Events</title></head><body></body></html>", "events.html"),
    pageUrl: "https://owner.github.io/project/events.html",
    siteUrl: "https://owner.github.io",
  });
  assert.equal(projectCanonical.ok, true);
  if (projectCanonical.ok) {
    assert.equal(projectCanonical.text.includes('href="https://owner.github.io/project/events.html"'), true);
  }
  const sharing = buildPatch("og.missing", patchInput("<html><head><title>Events</title><meta name=\"description\" content=\"Dinner on the terrace.\"></head><body><h1>Events</h1></body></html>"));
  assert.equal(sharing.ok, true);
  if (sharing.ok) {
    assert.equal(sharing.text.includes("og:title"), true);
    assert.equal(sharing.text.includes("og:image"), false);
  }
  const gap = closeHeadingGap("<html><body><h1>Menu</h1><h3>Dinner</h3></body></html>");
  assert.equal(gap.ok, true);
  if (gap.ok) {
    assert.equal(gap.text.includes("<h2>Dinner</h2>"), true);
    assert.equal(gap.text.includes("<h3>"), false);
  }
  assert.equal(sitemapXml(["https://owner.github.io/project/", "https://owner.github.io/project/events.html"]).includes("https://owner.github.io/project/events.html"), true);
  assert.equal(robotsTxt("https://owner.github.io/project/sitemap.xml").includes("Allow: /"), true);
  assert.equal(publicSiteFile("https://owner.github.io", "project", "robots.txt"), "https://owner.github.io/project/robots.txt");
  const thin = buildPatch("content.thin", { ...patchInput("<html><body><h1>Bucks Home Value</h1><p>The office is in Bucks County.</p></body></html>"), value: "The office is in Bucks County." });
  assert.equal(thin.ok, true);
  const invented = buildPatch("content.thin", { ...patchInput("<html><body><h1>Bucks Home Value</h1></body></html>"), value: "Award winning valuation experts." });
  assert.equal(invented.ok, false);
  const longer = extendDescription("<html><head><meta name=\"description\" content=\"Dinner.\"></head><body><p>Dinner on the terrace for guests who book the evening menu.</p></body></html>");
  assert.equal(longer !== null && longer.length >= 50 && longer.length <= 160, true);
  const clipped = extendDescription(`<html><head><meta name="description" content="${"Call the office today for a short visit.".padEnd(44, "x")}"></head><body><p>${"The terrace is open for dinner every evening and guests can book a table by phone. ".repeat(4)}</p></body></html>`);
  assert.equal(clipped !== null && clipped.length >= 50 && clipped.length <= 160, true);
});

test("text fixes reject invented facts and overlong titles", () => {
  assert.equal(inventedClaim("Award winning office", `${profile.businessName} ${html}`)?.includes("award") ?? false, true);
  const rejected = buildPatch("title.missing", { ...patchInput("<html><head></head><body>Bucks Home Value</body></html>"), value: "x".repeat(61) });
  assert.equal(rejected.ok, false);
  const accepted = buildPatch("title.too-short", { ...patchInput("<html><head><title>Hi</title></head><body>Bucks Home Value</body></html>"), value: "Bucks Home Value" });
  assert.equal(accepted.ok, true);
});

test("paths and caps block traversal and oversized changes", () => {
  assert.notEqual(allowedRepoPath("", "../secret.html"), null);
  assert.notEqual(allowedRepoPath("", ".github/workflows/ci.html"), null);
  assert.notEqual(allowedRepoPath("", "package.json"), null);
  assert.equal(allowedRepoPath("site", "site/index.html"), null);
  assert.match(overCap(26, 1, 10) ?? "", /25/);
  assert.match(overCap(1, 801, 10) ?? "", /800/);
});

test("undo stops when the merged lines changed", async () => {
  const job = sampleJob();
  const conflict = await revertFix({
    transport: mock(() => ({ status: 201, headers: {}, body: {} })),
    owner: "o",
    repo: "r",
    defaultBranch: "main",
    headSha: "head",
    treeSha: "tree",
    job: { ...job, state: "merged" },
    current: [{ path: "index.html", text: "changed after merge" }],
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok && "code" in conflict) {
    assert.equal(conflict.code, "conflict");
    assert.match(conflict.message, /cannot be undone cleanly/);
  }
});

test("a merged pull request is detected by polling and stays unconfirmed until a recrawl is clean", () => {
  const job = { ...sampleJob(), state: "pr_open" as const, pullNumber: 7 };
  assert.equal(pollDue(null, new Date()), true);
  assert.equal(pollDue(new Date().toISOString(), new Date()), false);
  const merged = applyPullState(job, { state: "merged", mergeSha: "abc123" }, "2026-11-23T01:00:00.000Z");
  assert.equal(merged.event, "fix_merged");
  assert.equal(merged.job.mergeSha, "abc123");
  assert.equal(merged.job.confirmation, "unconfirmed");
  const still = confirmAgainst(merged.job, [{ ruleId: "twitter.missing", foldKey: "https://example.com/" }]);
  assert.equal(still.confirmation, "unconfirmed");
  const clean = confirmAgainst({ ...merged.job, folds: ["https://example.com/"] }, []);
  assert.equal(clean.confirmation, "fixed");
  const logged = JSON.stringify(auditDetails(job, { hash: "abc" }));
  assert.equal(logged.includes("<html"), false);
  assert.equal(logged.includes("ghs_"), false);
  assert.equal(JSON.stringify(publicFix(job)).includes("ghs_secret"), false);
});

test("a static page maps to one verified file and a scan goes stale", () => {
  const mapped = mapPages({
    siteUrl: "https://example.com",
    contentRoot: "",
    pageUrls: ["https://example.com/", "https://www.example.com/index.html"],
    repoFiles: [{ path: "index.html", sha: "abc" }],
  });
  assert.equal(mapped[0]?.verified, true);
  assert.equal(mapped[0]?.filePath, "index.html");
  const project = mapPages({
    siteUrl: "https://owner.github.io",
    contentRoot: "",
    repoName: "project",
    pageUrls: ["https://owner.github.io/project/", "https://owner.github.io/project/events.html"],
    repoFiles: [{ path: "index.html", sha: "a" }, { path: "events.html", sha: "b" }],
  });
  assert.equal(project[0]?.urlPath, "/project");
  assert.equal(project[0]?.filePath, "index.html");
  assert.equal(project[0]?.verified, true);
  assert.equal(project[1]?.filePath, "events.html");
  assert.equal(project[1]?.verified, true);
  const scan = confirmedScan();
  assert.equal(scanReady(scan, new Date(Date.parse(scan.confirmedAt ?? "") + 25 * 60 * 60 * 1000), "head"), "The repo scan is out of date. Run it again and confirm it.");
  assert.equal(permissionsAllowWrite({ contents: "write", pullRequests: "read" }), false);
  assert.equal(permissionsAllowWrite({ contents: "write", pullRequests: "write" }), true);
  assert.match(fixBranch("twitter.missing", "Ab12"), /^autopost\/twitter-missing-/);
});

function patchInput(source: string, filePath = "index.html") {
  return { source, pageUrl: "https://example.com/", siteUrl: "https://example.com", filePath, profile };
}

function pageFile() {
  return { urlPath: "/", filePath: "index.html", blobSha: "abc", source: html, verified: true };
}

function confirmedScan(): SiteScan {
  return {
    targetId: "target",
    status: "confirmed",
    headSha: "head",
    scannedAt: "2026-11-23T00:00:00.000Z",
    confirmedAt: "2026-11-23T00:00:00.000Z",
    files: [{ urlPath: "/", filePath: "index.html", sha: "abc", verified: true }],
  };
}

function sampleJob(): FixJob {
  const before = html;
  const patched = buildPatch("twitter.missing", patchInput(before));
  const after = patched.ok ? patched.text : before;
  const second = "<html><head><title>About Bucks Home Value</title></head></html>";
  const files: FixFile[] = [
    { path: "index.html", blobSha: "abc", beforeHash: fileHash(before), afterHash: fileHash(after), before, after },
    { path: "about.html", blobSha: "def", beforeHash: fileHash(second), afterHash: fileHash(second), before: second, after: second },
  ];
  return {
    fixId: "fix1",
    targetId: "target",
    ruleId: "twitter.missing",
    state: "approved",
    pages: ["/", "/about"],
    files,
    approvedHash: contentHash(files),
    branch: null,
    pullNumber: null,
    pullUrl: null,
    mergeSha: null,
    revertUrl: null,
    folds: ["https://example.com/"],
    proposal: null,
    warnings: [],
    failure: null,
    confirmation: null,
    syncedAt: null,
    createdAt: "2026-11-23T00:00:00.000Z",
    updatedAt: "2026-11-23T00:00:00.000Z",
  };
}

function mock(run: (call: { method: string; path: string; body?: unknown }) => { status: number; headers: Record<string, string | undefined>; body: unknown }): GithubTransport {
  return async (call) => {
    const response = run(call);
    return { status: response.status, headers: Object.fromEntries(Object.entries(response.headers).filter((entry): entry is [string, string] => typeof entry[1] === "string")), body: response.body };
  };
}
