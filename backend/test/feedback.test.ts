import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { catalog, type FeedbackCode } from "../src/feedback/catalog";
import { errorMiddleware, shapeError } from "../src/feedback/http";

const banned = /econn|mongo|\bjson\b|\btoken\b|stack trace|\b[45]\d\d\b/i;

test("every catalog entry has a title, message, and next step in plain words", () => {
  for (const [code, entry] of Object.entries(catalog)) {
    assert.ok(entry.title.length > 0, code);
    assert.ok(entry.message.length > 0 && entry.message.length <= 220, code);
    assert.ok(entry.next.length > 0 && entry.next.length <= 220, code);
    assert.equal(banned.test(`${entry.title} ${entry.message} ${entry.next}`), false, code);
  }
});

test("every feedback code used in the source has a catalog entry", () => {
  const root = path.resolve("src");
  const used = new Set<string>();
  for (const file of walk(root)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/reasonCode:\s*"([a-z_]+)"/g)) {
      used.add(match[1] ?? "");
    }
    for (const match of text.matchAll(/code:\s*"([a-z_]+)"/g)) {
      const code = match[1] ?? "";
      if (code in catalog) used.add(code);
    }
  }
  used.add("job_failed");
  for (const code of used) {
    assert.equal(code in catalog, true, code);
  }
  const sample: FeedbackCode = "internal";
  assert.equal(catalog[sample].message.includes("Try again"), true);
});

test("a wrong sign-in says the email or password was not accepted", () => {
  const body = shapeError(
    { error: { code: "INVALID_LOGIN", message: "The email or password is wrong." } },
    401,
    "req-login",
  );
  assert.equal(body?.code, "sign_in_failed");
  assert.equal(body?.message, "That email or password was not accepted.");
  assert.equal(String(body?.message).includes("signed in to do that"), false);
});

test("profile field details stay a form error", () => {
  const body = shapeError(
    {
      error: {
        code: "VALIDATION",
        message: "Check the highlighted fields.",
        details: "Installation id: Enter the GitHub installation id, or leave it blank.",
        fieldErrors: { installationId: "Enter the GitHub installation id, or leave it blank." },
      },
    },
    400,
    "req-fields",
  );
  assert.equal(body?.code, "validation");
  assert.equal(body?.message, "Installation id: Enter the GitHub installation id, or leave it blank.");
  assert.equal((body?.fieldErrors as { installationId?: string } | undefined)?.installationId, "Enter the GitHub installation id, or leave it blank.");
});

test("the error middleware returns the standard shape and hides secrets", () => {
  const logs: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    logs.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  const body = shapeError(
    { error: { code: "INTERNAL", message: "Mongo failed with token ghs_secret and password hunter2" } },
    500,
    "req-1",
  );
  assert.equal(body?.code, "internal");
  assert.equal(JSON.stringify(body).includes("ghs_secret"), false);
  assert.equal(JSON.stringify(body).includes("hunter2"), false);
  assert.equal(typeof body?.requestId, "string");
  assert.equal(typeof body?.hint, "string");
  assert.equal(typeof body?.retryable, "boolean");

  let sent: unknown;
  const res = {
    locals: { requestId: "req-2" },
    headersSent: false,
    status(code: number) {
      assert.equal(code, 500);
      return this;
    },
    json(payload: unknown) {
      sent = payload;
    },
  };
  errorMiddleware(new Error("token super-secret at db.ts:1"), {} as never, res as never, (() => undefined) as never);
  process.stderr.write = original;
  assert.equal(JSON.stringify(sent).includes("super-secret"), false);
  assert.match(logs.join("\n"), /req-2/);
  assert.equal(logs.join("\n").includes("super-secret"), false);
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
  });
}
