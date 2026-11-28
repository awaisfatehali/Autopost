import assert from "node:assert/strict";
import test from "node:test";

import { checkCsrf } from "../src/auth/csrf";
import { loginFailureMessage, SIGN_IN_SLOW, withStageTimeout } from "../src/auth/login-timing";
import { mongodbSrvToStandard, mongoOptions } from "../src/db";
import { loadFrontendEnv } from "../../frontend/src/env";

test("a database timeout becomes the plain sign-in message and hides the host", () => {
  const error = new Error("queryTxt ETIMEOUT cluster.example.mongodb.net");
  error.name = "MongoServerSelectionError";
  const message = loginFailureMessage(error);
  assert.equal(message, SIGN_IN_SLOW);
  assert.equal(message?.includes("cluster"), false);
  assert.equal(message?.includes("mongodb"), false);
});

test("sign-in stops waiting instead of hanging", async () => {
  const started = Date.now();
  await assert.rejects(withStageTimeout(new Promise(() => undefined), 40), (error: unknown) => error instanceof Error && error.message === SIGN_IN_SLOW);
  assert.ok(Date.now() - started < 500);
});

test("the database connection is reused with a bounded server selection timeout on IPv4", () => {
  const options = mongoOptions();
  assert.equal(options.serverSelectionTimeoutMS, 12_000);
  assert.equal(options.family, 4);
});

test("an srv address becomes a direct address with the resolved hosts", () => {
  const uri = mongodbSrvToStandard(
    "mongodb+srv://reader:p%40ss@cluster.example.net/app?retryWrites=true",
    [{ name: "one.example.net", port: 27017, priority: 0, weight: 0 }, { name: "two.example.net", port: 27017, priority: 0, weight: 0 }],
    "authSource=admin&replicaSet=example",
  );
  assert.equal(uri.startsWith("mongodb://reader:p%40ss@one.example.net:27017,two.example.net:27017/app?"), true);
  assert.equal(uri.includes("tls=true"), true);
  assert.equal(uri.includes("replicaSet=example"), true);
  assert.equal(uri.includes("mongodb+srv"), false);
});

test("localhost in the API address is rewritten to 127.0.0.1 and loopback origins match", () => {
  const env = loadFrontendEnv({ BACKEND_URL: "http://localhost:4000", BFF_SHARED_SECRET: "x".repeat(16), NODE_ENV: "development" });
  assert.equal(env.backendUrl, "http://127.0.0.1:4000");
  const request = new Request("http://127.0.0.1:4000/api/auth/login", { method: "POST", headers: { origin: "http://localhost:3200", "x-requested-with": "seo" } });
  assert.equal(checkCsrf(request, "http://127.0.0.1:3200"), true);
});
