import assert from "node:assert/strict";
import test from "node:test";

import { callModel, providerMessage } from "../src/ai/call-model";
import { parseJsonObject } from "../src/ai/parse";
import { addKnownUsage, budgetStop, readUsage, type BudgetState } from "../src/ai/usage";
import { auditDocument } from "../src/logs/redact";

const budget: BudgetState = { usedTokens: 0, usedCost: 0, tokenLimit: 1000, costLimit: 1 };

test("valid JSON is accepted and a missing cost stays unknown", async () => {
  let url = "";
  let auth = "";
  let sent = "";
  const result = await callModel({
    ...base(),
    budget,
    fetchImpl: (target, init) => {
      url = String(target);
      auth = new Headers(init?.headers).get("authorization") ?? "";
      sent = String(init?.body ?? "");
      return fake({ content: "{\"ok\":true}", usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } })(target, init);
    },
    accept: (value) => value.ok === true,
  });
  assert.equal(url, "https://api.openai.com/v1/chat/completions");
  assert.equal(auth, "Bearer test-key");
  const body = JSON.parse(sent) as { max_completion_tokens?: number; max_tokens?: number; temperature?: number };
  assert.equal(body.max_completion_tokens, 100);
  assert.equal(body.max_tokens, undefined);
  assert.equal(body.temperature, undefined);
  assert.match(sent, /json_object/);
  assert.equal(sent.includes("test-key"), false);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.calls[0]?.usage.costState, "unknown");
    assert.equal(result.calls[0]?.usage.tokenState, "known");
  }
});

test("malformed JSON is repaired once and an empty body is not success", async () => {
  let calls = 0;
  const repaired = await callModel({
    ...base(),
    budget,
    fetchImpl: fake(() => {
      calls += 1;
      return calls === 1
        ? { content: "sure, here you go", usage: { prompt_tokens: 3, completion_tokens: 3, cost: 0 } }
        : { content: "{\"ok\":true}", usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0 } };
    }),
    accept: (value) => value.ok === true,
  });
  assert.equal(repaired.ok, true);
  assert.equal(calls, 2);

  const empty = await callModel({
    ...base(),
    budget,
    fetchImpl: fake({ content: "   ", usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0 } }),
    accept: () => true,
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.code, "malformed");
  }
});

test("a missing OpenAI model is reported before any request", async () => {
  let called = false;
  const missing = await callModel({
    ...base(),
    model: "   ",
    budget,
    fetchImpl: () => {
      called = true;
      return Promise.reject(new Error("should not be called"));
    },
    accept: () => true,
  });
  assert.equal(called, false);
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.message, "Set OPENAI_FAST_MODEL in the server environment.");
  }
});

test("a paid model id is blocked until the switch is on", async () => {
  const blocked = await callModel({
    ...base(),
    model: "openai/gpt-test",
    allowPaid: false,
    budget,
    fetchImpl: () => Promise.reject(new Error("should not be called")),
    accept: () => true,
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "model");
  }
});

test("the budget stops a call and a timeout is not success", async () => {
  let called = false;
  const stopped = await callModel({
    ...base(),
    budget: { usedTokens: 1000, usedCost: 0, tokenLimit: 1000, costLimit: 1 },
    fetchImpl: () => {
      called = true;
      return Promise.reject(new Error("should not be called"));
    },
    accept: () => true,
  });
  assert.equal(stopped.ok, false);
  if (!stopped.ok) {
    assert.equal(stopped.code, "budget");
  }
  assert.equal(called, false);
  assert.equal(budgetStop({ usedTokens: 1, usedCost: 1, tokenLimit: 10, costLimit: 1 }), "cost_budget");

  const timed = await callModel({
    ...base(),
    timeoutMs: 20,
    budget,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    }),
    accept: () => true,
  });
  assert.equal(timed.ok, false);
  if (!timed.ok) {
    assert.equal(timed.code, "timeout");
    assert.equal(timed.calls[0]?.usage.costState, "unknown");
  }
});

test("json around a preamble is read and a truncated object is not", () => {
  assert.deepEqual(parseJsonObject("Here is the draft:\n{\"ok\":true}"), { ok: true });
  assert.equal(parseJsonObject("{ \"title\": \"Hi\""), null);
});

test("a provider rejection stays a plain sentence and hides the key", () => {
  const message = providerMessage({
    error: {
      message: "Provider returned error",
      metadata: { raw: JSON.stringify({ error: { message: "API key not valid. Please pass a valid API key. sk-test" } }) },
    },
  });
  assert.equal(message, "This model is unavailable right now. Choose another model in settings.");
  assert.equal(message.includes("sk-test"), false);
  assert.equal(providerMessage({ error: { message: "Model call failed: invalid request (400)" } }), "This model cannot run that request. Choose another model in settings.");
  assert.equal(providerMessage({ error: { message: "You exceeded your current quota, please check your plan and billing details." } }), "OpenAI has paused requests for this key. Wait a minute and try again.");
});

test("known usage adds up and unknown cost does not", () => {
  const known = readUsage({ usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.25 } });
  const missing = readUsage({ usage: { prompt_tokens: 2, completion_tokens: 2 } });
  const next = addKnownUsage(addKnownUsage(budget, known), missing);
  assert.equal(next.usedTokens, 19);
  assert.equal(next.usedCost, 0.25);
  assert.equal(missing.costState, "unknown");
});

test("audit details drop secrets and prompt bodies", () => {
  const stored = auditDocument({
    action: "ai_test",
    actor: "owner@example.com",
    targetId: null,
    at: new Date("2026-11-22T00:00:00Z"),
    details: { model: "google/gemma-4-31b-it:free", prompt: "secret prompt", password: "hunter2", nested: { apiKey: "sk-live", note: "kept" } },
  });
  const details = stored.details as { model?: string; prompt?: string; password?: string; nested?: { apiKey?: string; note?: string } };
  assert.equal(details.model, "google/gemma-4-31b-it:free");
  assert.equal(details.prompt, undefined);
  assert.equal(details.password, undefined);
  assert.equal(details.nested?.apiKey, undefined);
  assert.equal(details.nested?.note, "kept");
});

function base() {
  return {
    task: "connection_test" as const,
    modelTask: "fast" as const,
    system: "Reply with JSON.",
    prompt: "Return ok.",
    model: "google/gemma-4-31b-it:free",
    allowPaid: false,
    apiKey: "test-key",
    baseUrl: "https://openrouter.ai/api/v1",
    timeoutMs: 1000,
    maxTokens: 100,
  };
}

function fake(answer: { content: string; usage: Record<string, number> } | (() => { content: string; usage: Record<string, number> })): typeof fetch {
  return () => {
    const body = typeof answer === "function" ? answer() : answer;
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: body.content } }], usage: body.usage }), { status: 200 }));
  };
}
