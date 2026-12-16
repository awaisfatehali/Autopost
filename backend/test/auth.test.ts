import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { hashPassword } from "../src/auth/password";
import { checkCsrf } from "../src/auth/csrf";
import { API_ACCESS, PAGE_ACCESS, pageGate, sessionPrecheck } from "../src/auth/gate";
import { LOCK_AFTER, takeBucket } from "../src/auth/lockout";
import { loginWith, type AdminRecord, type AdminStore } from "../src/auth/login";
import { cookieOptions } from "../src/auth/session";

const root = path.resolve(".");

test("every page and API route requires a session except login", () => {
  for (const [pathname, access] of Object.entries(PAGE_ACCESS)) {
    assert.equal(pageGate(pathname, false), access === "public" ? "allow" : "login");
    if (access !== "public") {
      assert.equal(pageGate(pathname, true), "allow");
    }
  }
  const source = readFileSync(path.join(root, "src", "server.ts"), "utf8");
  for (const [key, access] of Object.entries(API_ACCESS)) {
    const [method, route] = key.split(" ");
    assert.match(source, new RegExp(`app\\.${method?.toLowerCase()}\\("${route}"`));
    const guard = access === "public" ? 'guard(env, "public")' : access === "write" ? 'guard(env, "write")' : access === "admin" ? 'guard(env, "admin")' : 'guard(env, "session")';
    assert.equal(source.includes(`${method?.toLowerCase()}("${route}", ${guard}`), true, key);
  }
});

test("CSRF rejects a missing header and a foreign origin", () => {
  const origin = "http://127.0.0.1:3200";
  const ok = new Request("http://127.0.0.1:3200/api/profile", { method: "PUT", headers: { origin, "x-requested-with": "seo" } });
  const missing = new Request("http://127.0.0.1:3200/api/profile", { method: "PUT", headers: { origin } });
  const foreign = new Request("http://127.0.0.1:3200/api/profile", { method: "PUT", headers: { origin: "https://evil.example", "x-requested-with": "seo" } });
  assert.equal(checkCsrf(ok, origin), true);
  assert.equal(checkCsrf(missing, origin), false);
  assert.equal(checkCsrf(foreign, origin), false);
  assert.equal(sessionPrecheck({ method: "PUT", access: "write", role: "admin", csrfOk: false }).ok, false);
});

test("a viewer cannot change data and a missing session is rejected", () => {
  const viewer = sessionPrecheck({ method: "PUT", access: "write", role: "viewer", csrfOk: true });
  const missing = sessionPrecheck({ method: "GET", access: "session", role: null, csrfOk: true });
  assert.equal(viewer.ok, false);
  if (!viewer.ok) {
    assert.equal(viewer.status, 403);
  }
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.status, 401);
  }
  assert.equal(sessionPrecheck({ method: "GET", access: "session", role: "viewer", csrfOk: true }).ok, true);
  const logs = sessionPrecheck({ method: "GET", access: "admin", role: "viewer", csrfOk: true });
  assert.equal(logs.ok, false);
  if (!logs.ok) {
    assert.equal(logs.status, 403);
  }
  assert.equal(sessionPrecheck({ method: "GET", access: "admin", role: "admin", csrfOk: true }).ok, true);
});

test("login rate limit and lockout", async () => {
  const buckets = new Map();
  const now = 1_000;
  for (let index = 0; index < 8; index += 1) {
    assert.equal(takeBucket(buckets, "local", now).ok, true);
  }
  assert.equal(takeBucket(buckets, "local", now).ok, false);

  const admin: AdminRecord = {
    adminId: "admin-1",
    email: "owner@example.com",
    passwordHash: await hashPassword("correct-horse-battery"),
    role: "admin",
    failedLoginAttempts: 0,
    lockUntil: null,
  };
  const store = memoryStore(admin);
  for (let index = 0; index < LOCK_AFTER; index += 1) {
    const result = await loginWith(store, { email: admin.email, password: "wrong-password-value", secret: "s".repeat(32), now: new Date("2026-11-22T12:00:00Z") });
    assert.equal(result.ok, false);
  }
  const locked = await loginWith(store, { email: admin.email, password: "correct-horse-battery", secret: "s".repeat(32), now: new Date("2026-11-22T12:01:00Z") });
  assert.equal(locked.ok, false);
  if (!locked.ok) {
    assert.equal(locked.code, "LOCKED");
  }
});

test("the production cookie is httpOnly, secure, and sameSite", () => {
  const cookie = cookieOptions(true);
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.secure, true);
  assert.equal(cookie.sameSite, "lax");
  assert.ok(cookie.maxAge > 0);
});

function memoryStore(admin: AdminRecord): AdminStore {
  return {
    async findByEmail(email) {
      return email === admin.email ? admin : null;
    },
    async saveFailure(_id, attempts, lockUntil) {
      admin.failedLoginAttempts = attempts;
      admin.lockUntil = lockUntil;
    },
    async saveSuccess() {
      admin.failedLoginAttempts = 0;
      admin.lockUntil = null;
    },
    async createSession() {
      return undefined;
    },
  };
}
