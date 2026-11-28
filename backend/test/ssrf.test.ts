import assert from "node:assert/strict";
import test from "node:test";

import { classifyAddress, safeGet } from "../../seo/src/index";
import { loadEnv } from "../src/env";

test("SSRF blocks private, loopback, other schemes, and oversized bodies", async () => {
  assert.equal(classifyAddress("10.1.2.3", false), "denied");
  assert.equal(classifyAddress("127.0.0.1", false), "denied");
  assert.equal(classifyAddress("169.254.169.254", false), "denied");
  assert.equal(classifyAddress("127.0.0.1", true), "public");
  assert.equal((await safeGet(call("http://10.0.0.8/"))).ok, false);
  assert.equal((await safeGet(call("http://127.0.0.1/"))).ok, false);
  assert.equal((await safeGet(call("file:///etc/passwd"))).ok, false);
  const huge = await safeGet({ ...call("http://8.8.8.8/"), maxBytes: 8, request: async () => ({ status: 200, headers: {}, body: new Uint8Array(20) }) });
  assert.equal(huge.ok, false);
  if (!huge.ok) {
    assert.equal(huge.reason, "size");
  }
});

test("SSRF re-checks redirects and DNS answers", async () => {
  const redirect = await safeGet({
    ...call("http://8.8.8.8/start"),
    request: async () => ({ status: 302, headers: { location: "http://127.0.0.1/secret" }, body: new Uint8Array() }),
  });
  assert.equal(redirect.ok, false);
  let calls = 0;
  const rebound = await safeGet({
    ...call("http://public.example/page"),
    seedHost: "public.example",
    lookup: async () => {
      calls += 1;
      return calls === 1 ? ["8.8.8.8"] : ["10.0.0.1"];
    },
    request: async () => ({ status: 302, headers: { location: "http://public.example/next" }, body: new Uint8Array() }),
  });
  assert.equal(rebound.ok, false);
  if (!rebound.ok) {
    assert.equal(rebound.reason, "address");
  }
});

test("production ignores the loopback crawl flag", () => {
  const env = loadEnv({
    NODE_ENV: "production",
    MONGODB_URI: "mongodb://127.0.0.1:27017/client_seo",
    SESSION_SECRET: "x".repeat(32),
    BFF_SHARED_SECRET: "b".repeat(16),
    APP_ORIGIN: "http://127.0.0.1:3200",
    CRAWL_ALLOW_LOOPBACK: "true",
  });
  assert.equal(env.allowLoopback, false);
});

function call(url: string) {
  let seedHost = "example.com";
  try {
    seedHost = new URL(url).hostname || seedHost;
  } catch {
    seedHost = "example.com";
  }
  return {
    url,
    seedHost,
    allowLoopback: false,
    maxBytes: 1000,
    maxRedirects: 3,
    timeoutMs: 1000,
    lookup: async () => ["8.8.8.8"],
  };
}
