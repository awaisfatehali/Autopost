import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { failureOf, repoPath } from "../src/github/http";
import { createGithubRead } from "../src/github/read";
import { resetTokenCache, signAppJwt } from "../src/github/token";
import { createGithubWrite } from "../src/github/write";
import { buildPatch } from "../src/fix/fixers";
import { openOrUpdate } from "../src/fix/publish";
import { contentHash, fileHash, type FixJob } from "../src/fix/state";
import { overCap } from "../src/fix/paths";
import { settleEach } from "../src/fix/status";

test("only the write module mutates GitHub, and every call stays on api.github.com", () => {
  const root = path.resolve("src");
  const offenders: string[] = [];
  for (const file of walk(root)) {
    const text = readFileSync(file, "utf8");
    const relative = path.relative(root, file).replaceAll("\\", "/");
    if (/https?:\/\/(?!api\.github\.com)[a-z0-9.-]*github\.com/i.test(text)) {
      offenders.push(`${relative} uses a GitHub host other than api.github.com`);
    }
    if (relative === "github/write.ts" || relative === "github/token.ts") {
      continue;
    }
    if (/\/merges\b|"method":\s*"MERGE"/i.test(text)) {
      offenders.push(`${relative} mentions a merge call`);
    }
    if (/\b(POST|PATCH|PUT|DELETE)\b/.test(text) && /\/git\/|\/pulls|\/merges/.test(text)) {
      offenders.push(`${relative} writes to GitHub`);
    }
  }
  assert.deepEqual(offenders, []);
  assert.equal(readFileSync(path.resolve("src/github/write.ts"), "utf8").includes("/merges"), false);
  assert.equal(readFileSync(path.resolve("src/github/token.ts"), "utf8").includes("https://api.github.com"), true);
});

test("owner, repo, and branch names are rejected before they reach a URL", () => {
  assert.throws(() => repoPath("../owner", "repo", "/git/refs"), /not valid/);
  assert.throws(() => repoPath("owner", "repo name", "/git/refs"), /not valid/);
  assert.equal(repoPath("owner", "repo.name", "/git/refs"), "/repos/owner/repo.name/git/refs");
});

test("the app JWT is RS256, skewed back 60 seconds, and expires within 10 minutes", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  const now = Date.UTC(2026, 10, 23, 12, 0, 0);
  const token = signAppJwt("123", pem, now);
  const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { iat: number; exp: number };
  assert.equal(token.split(".")[0] && JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString()).alg, "RS256");
  assert.equal(payload.iat, Math.floor(now / 1000) - 60);
  assert.equal(payload.exp - payload.iat, 600);
  assert.throws(() => signAppJwt("123", "not-a-key"), /not valid/);
  try {
    signAppJwt("123", "BEGIN PRIVATE KEY sample");
  } catch (error) {
    assert.equal(error instanceof Error && error.message.includes("BEGIN"), false);
  }
});

test("installation tokens are cached and a GitHub error never includes the token", async () => {
  resetTokenCache();
  let posts = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    assert.equal(url.startsWith("https://api.github.com/"), true);
    if (init?.method === "POST") {
      posts += 1;
      return new Response(JSON.stringify({ token: "ghs_secret_value", expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() }), { status: 201 });
    }
    return new Response(JSON.stringify({ token: "ghs_secret_value", message: "no" }), { status: 403, headers: { "retry-after": "0" } });
  };
  const { installationTransport } = await import("../src/github/token");
  const env = { githubAppId: "1", githubPrivateKey: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString() };
  const first = await installationTransport(env as never, "42", fetchImpl);
  const second = await installationTransport(env as never, "42", fetchImpl);
  assert.equal(first.ok && second.ok, true);
  assert.equal(posts, 1);
  const failure = failureOf({ status: 403, headers: { "x-ratelimit-remaining": "0", "retry-after": "1" }, body: { token: "ghs_secret_value" } });
  assert.equal(JSON.stringify(failure).includes("ghs_secret_value"), false);
  assert.equal(failure?.code, "rate_limited");
  const missing = failureOf({ status: 403, headers: {}, body: { token: "ghs_secret_value" } });
  assert.match(missing?.message ?? "", /permission/i);
  assert.equal(JSON.stringify(missing).includes("ghs_"), false);
  const unknownApp = failureOf({ status: 404, headers: {}, body: { message: "Integration not found" } });
  assert.match(unknownApp?.message ?? "", /App ID/);
  assert.equal(unknownApp?.message.includes("Integration"), false);
});

test("a file over 1 MB is read from the blob API and keeps the BOM and CRLF", async () => {
  const text = `\uFEFF<h1>Büchs</h1>\r\n`;
  const read = createGithubRead(async (call) => {
    if (call.path.includes("/contents/")) {
      return { status: 200, headers: {}, body: { sha: "abc", size: 1_000_001, content: "" } };
    }
    return { status: 200, headers: {}, body: { content: Buffer.from(text).toString("base64"), encoding: "base64" } };
  });
  const file = await read.blobSha("owner", "repo", "index.html", "main");
  assert.equal(file.ok, true);
  if (file.ok) {
    assert.equal(file.text, text);
  }
});

test("merge publishes an autopost pull request and refuses the default branch", async () => {
  const calls: string[] = [];
  const write = createGithubWrite(async (call) => {
    calls.push(`${call.method} ${call.path}`);
    return { status: 200, headers: {}, body: { sha: "merged-sha", merged: true } };
  });
  const refused = await write.mergePullRequest("owner", "repo", 7, "main", "main");
  assert.equal(refused.ok, false);
  const merged = await write.mergePullRequest("owner", "repo", 7, "autopost/fix-abc", "main");
  assert.equal(merged.ok, true);
  if (merged.ok) {
    assert.equal(merged.sha, "merged-sha");
  }
  assert.deepEqual(calls, ["PUT /repos/owner/repo/pulls/7/merge"]);
});

test("merge uses squash when merge commits are disabled and waits while GitHub is still checking", async () => {
  const methods: string[] = [];
  const squash = createGithubWrite(async (call) => {
    const body = call.body as { merge_method?: string } | undefined;
    if (body?.merge_method !== undefined) methods.push(body.merge_method);
    if (body?.merge_method === "merge") {
      return { status: 405, headers: {}, body: { message: "Merge commits are not allowed on this repository." } };
    }
    return { status: 200, headers: {}, body: { sha: "squash-sha", merged: true } };
  });
  const merged = await squash.mergePullRequest("owner", "repo", 7, "autopost/fix-abc", "main");
  assert.equal(merged.ok, true);
  assert.deepEqual(methods, ["merge", "squash"]);

  let reads = 0;
  const waiting = createGithubWrite(async (call) => {
    if (call.method === "GET") {
      reads += 1;
      return { status: 200, headers: {}, body: { mergeable: null, mergeable_state: "unknown" } };
    }
    if (reads === 0) {
      return { status: 405, headers: {}, body: { message: "Pull Request is not mergeable" } };
    }
    return { status: 200, headers: {}, body: { sha: "later-sha", merged: true } };
  });
  const later = await waiting.mergePullRequest("owner", "repo", 7, "autopost/fix-abc", "main");
  assert.equal(later.ok, true);
  if (later.ok) assert.equal(later.sha, "later-sha");

  const conflict = createGithubWrite(async (call) => {
    if (call.method === "GET") return { status: 200, headers: {}, body: { mergeable: false, mergeable_state: "dirty" } };
    return { status: 409, headers: {}, body: { message: "This branch has conflicts that must be resolved" } };
  });
  const blocked = await conflict.mergePullRequest("owner", "repo", 7, "autopost/fix-abc", "main");
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.message, /conflicts with the default branch/);
});

test("a moved fix branch is not overwritten and an executable mode is kept", async () => {
  const write = createGithubWrite(async (call) => {
    if (call.method === "GET" && call.path.includes("/git/ref/")) {
      return { status: 200, headers: {}, body: { object: { sha: "someone-else" } } };
    }
    return { status: 201, headers: {}, body: { sha: "new" } };
  });
  const refused = await write.commitFiles({
    owner: "owner",
    repo: "repo",
    branch: "autopost/fix-abc",
    defaultBranch: "main",
    parentSha: "old",
    treeSha: "tree",
    message: "Fix",
    files: [{ path: "index.html", content: "<html></html>\n", mode: "100755" }],
  });
  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.match(refused.message, /changed after this draft/);
  }
  let mode = "";
  let force: boolean | undefined;
  const allowed = createGithubWrite(async (call) => {
    if (call.method === "GET") {
      return { status: 200, headers: {}, body: { object: { sha: "old" } } };
    }
    if (call.path.endsWith("/git/trees")) {
      const body = call.body as { tree: { mode: string }[] };
      mode = body.tree[0]?.mode ?? "";
    }
    if (call.method === "PATCH") {
      force = (call.body as { force?: boolean }).force;
    }
    return { status: 201, headers: {}, body: { sha: "new" } };
  });
  const committed = await allowed.commitFiles({
    owner: "owner",
    repo: "repo",
    branch: "autopost/fix-abc",
    defaultBranch: "main",
    parentSha: "old",
    treeSha: "tree",
    message: "Fix",
    files: [{ path: "index.html", content: "<html></html>\n", mode: "100755" }],
  });
  assert.equal(committed.ok, true);
  assert.equal(mode, "100755");
  assert.equal(force, false);
});

test("two opens for the same fix cannot both create a pull request", async () => {
  let creates = 0;
  const transport = async (call: { method: string; path: string; body?: unknown }) => {
    if (call.method === "POST" && call.path.endsWith("/git/refs")) {
      creates += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    if (call.path.endsWith("/git/blobs") || call.path.endsWith("/git/trees") || call.path.endsWith("/git/commits")) {
      return { status: 201, headers: {}, body: { sha: "abc" } };
    }
    if (call.path.endsWith("/pulls")) {
      return { status: 201, headers: {}, body: { number: 1, html_url: "https://github.com/owner/repo/pull/1" } };
    }
    if (call.path.endsWith("/labels")) {
      return { status: 404, headers: {}, body: {} };
    }
    return { status: 200, headers: {}, body: {} };
  };
  const job = demoJob();
  const [left, right] = await Promise.all([
    openOrUpdate({ transport, owner: "owner", repo: "repo", defaultBranch: "main", headSha: "head", treeSha: "tree", job, problem: "Missing tag." }),
    openOrUpdate({ transport, owner: "owner", repo: "repo", defaultBranch: "main", headSha: "head", treeSha: "tree", job, problem: "Missing tag." }),
  ]);
  const results = [left, right];
  assert.equal(results.filter((item) => item.ok).length, 1);
  assert.equal(results.some((item) => !item.ok && item.message.includes("already being opened")), true);
  assert.equal(creates, 1);
});

test("one bad pull request does not stop the status poller", async () => {
  const seen: string[] = [];
  const finished = await settleEach([
    async () => { throw new Error("deleted branch"); },
    async () => { seen.push("second"); },
  ]);
  assert.equal(finished, 1);
  assert.deepEqual(seen, ["second"]);
});

test("stored originals above the size cap are refused", () => {
  assert.match(overCap(1, 1, 100_001) ?? "", /size/i);
  const patched = buildPatch("twitter.missing", {
    source: "<html><head><title>Home</title></head></html>",
    pageUrl: "https://example.com/",
    siteUrl: "https://example.com",
    filePath: "index.html",
    profile: { businessName: "Home", siteUrl: "https://example.com", allowedFacts: [] },
  });
  assert.equal(patched.ok, true);
});

function demoJob(): FixJob {
  const before = "<html><head><title>Home</title></head></html>";
  const after = "<html><head><title>Home</title>\n<meta name=\"twitter:card\" content=\"summary\"></head></html>";
  const files = [{ path: "index.html", blobSha: "abc", beforeHash: fileHash(before), afterHash: fileHash(after), before, after }];
  return {
    fixId: "fix",
    targetId: "target",
    ruleId: "twitter.missing",
    state: "approved",
    pages: ["/"],
    folds: ["https://example.com/"],
    files,
    proposal: null,
    approvedHash: contentHash(files),
    branch: null,
    pullNumber: null,
    pullUrl: null,
    mergeSha: null,
    revertUrl: null,
    warnings: [],
    failure: null,
    confirmation: null,
    syncedAt: null,
    createdAt: "2026-11-23T00:00:00.000Z",
    updatedAt: "2026-11-23T00:00:00.000Z",
  };
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
  });
}
