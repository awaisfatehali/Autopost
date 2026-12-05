import assert from "node:assert/strict";
import test from "node:test";

import { ConfigError, loadEnv } from "../src/env";

test("startup names invalid variables and hides values", () => {
  assert.throws(
    () => loadEnv({
      NODE_ENV: "test",
      MONGODB_URI: "not-a-database-super-secret-password",
      SESSION_SECRET: "too-short-secret",
      APP_ORIGIN: "ftp://files.example",
      BFF_SHARED_SECRET: "short",
      AI_ALLOW_PAID: "maybe",
      AI_FAST_TIMEOUT_MS: "soon",
    }),
    (error: unknown) => {
      assert.ok(error instanceof ConfigError);
      const message = error.message;
      for (const name of ["MONGODB_URI", "SESSION_SECRET", "BFF_SHARED_SECRET", "APP_ORIGIN", "AI_ALLOW_PAID", "AI_FAST_TIMEOUT_MS"]) {
        assert.equal(message.includes(name), true);
      }
      assert.equal(message.includes("super-secret-password"), false);
      assert.equal(message.includes("too-short-secret"), false);
      return true;
    },
  );
});

test("APP_ORIGIN keeps the site origin when a slash or quotes are pasted", () => {
  const env = loadEnv({
    NODE_ENV: "test",
    MONGODB_URI: "mongodb://127.0.0.1:27017/client_seo",
    SESSION_SECRET: "x".repeat(32),
    BFF_SHARED_SECRET: "b".repeat(16),
    APP_ORIGIN: '"https://client.example/"',
  });
  assert.equal(env.appOrigin, "https://client.example");
});

test("a valid environment loads", () => {
  const env = loadEnv({
    NODE_ENV: "test",
    MONGODB_URI: "mongodb://127.0.0.1:27017/client_seo",
    SESSION_SECRET: "x".repeat(32),
    BFF_SHARED_SECRET: "b".repeat(16),
    APP_ORIGIN: "http://127.0.0.1:3200",
  });
  assert.equal(env.appOrigin, "http://127.0.0.1:3200");
  assert.equal(env.aiApiKey, null);
  assert.equal(env.aiBaseUrl, "https://api.openai.com/v1");
});

test("an OpenAI key is used and older provider keys are ignored", () => {
  const env = loadEnv({
    NODE_ENV: "test",
    MONGODB_URI: "mongodb://127.0.0.1:27017/client_seo",
    SESSION_SECRET: "x".repeat(32),
    BFF_SHARED_SECRET: "b".repeat(16),
    APP_ORIGIN: "http://127.0.0.1:3200",
    OPENAI_API_KEY: "sk-test",
    OPENAI_FAST_MODEL: "gpt-test",
    OPENAI_WRITER_MODEL: "gpt-test",
    OPENAI_RESEARCH_MODEL: "gpt-test",
    OPENROUTER_API_KEY: "or-test",
    GEMINI_API_KEY: "gem-test",
    AI_BASE_URL: "https://openrouter.ai/api/v1",
  });
  assert.equal(env.aiApiKey, "sk-test");
  assert.equal(env.aiBaseUrl, "https://api.openai.com/v1");
  assert.equal(env.models.fast, "gpt-test");
  assert.equal(env.models.writer, "gpt-test");
  assert.equal(env.models.research, "gpt-test");
});
