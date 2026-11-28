import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { loadEnvFile } from "../src/env-file";

test("a quoted private key keeps every line", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "seo-env-"));
  const file = path.join(dir, ".env");
  writeFileSync(file, [
    "GITHUB_APP_ID=123",
    "GITHUB_APP_PRIVATE_KEY=\"-----BEGIN RSA PRIVATE KEY-----",
    "QUJD",
    "-----END RSA PRIVATE KEY-----",
    "\"",
    "PORT=4000",
  ].join("\n"));
  delete process.env.GITHUB_APP_ID;
  delete process.env.GITHUB_APP_PRIVATE_KEY;
  delete process.env.PORT;
  loadEnvFile(file);
  assert.equal(process.env.GITHUB_APP_ID, "123");
  assert.equal(process.env.GITHUB_APP_PRIVATE_KEY, "-----BEGIN RSA PRIVATE KEY-----\nQUJD\n-----END RSA PRIVATE KEY-----\n");
  assert.equal(process.env.PORT, "4000");
  delete process.env.GITHUB_APP_ID;
  delete process.env.GITHUB_APP_PRIVATE_KEY;
  delete process.env.PORT;
});

test("an existing variable is left alone", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "seo-env-"));
  const file = path.join(dir, ".env");
  writeFileSync(file, "PORT=4000\n");
  process.env.PORT = "1";
  loadEnvFile(file);
  assert.equal(process.env.PORT, "1");
  delete process.env.PORT;
});
