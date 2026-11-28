import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "./api";
import { reportNotice, setFeedbackBridge, type BridgeNotice } from "./feedback-bridge";

const notices: BridgeNotice[] = [];

afterEach(() => {
  notices.length = 0;
  setFeedbackBridge(null);
  vi.unstubAllGlobals();
});

describe("api client", () => {
  it("turns a standard error into a popup and an unknown error into the generic message", async () => {
    setFeedbackBridge({ push: (notice) => notices.push(notice), progress: () => ({ update: () => undefined, finish: () => undefined }) });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "validation", title: "Check the form", message: "Enter a web address that starts with https://", hint: "Fix the site URL.", requestId: "req-3", retryable: false }), { status: 400 })));
    const failed = await api("/api/profile", "PUT", { siteUrl: "nope" });
    expect(failed.ok).toBe(false);
    expect(notices[0]?.message).toContain("https://");
    expect(notices[0]?.requestId).toBe("req-3");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500, headers: { "content-type": "text/plain" } })));
    await api("/api/profile", "GET");
    expect(notices.at(-1)?.message).toContain("Something went wrong");
  });

  it("reports offline and timeout without throwing", async () => {
    setFeedbackBridge({ push: (notice) => notices.push(notice), progress: () => ({ update: () => undefined, finish: () => undefined }) });
    vi.stubGlobal("navigator", { onLine: false });
    const offline = await api("/api/profile", "GET");
    expect(offline.ok).toBe(false);
    expect(notices[0]?.message).toContain("couldn't reach the server");

    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    }));
    await api("/api/profile", "GET", undefined, { timeoutMs: 5 });
    expect(notices.at(-1)?.code).toBe("timeout");
  });

  it("sends the session popup with a sign-in action and ignores a second click", async () => {
    setFeedbackBridge({ push: (notice) => notices.push(notice), progress: () => ({ update: () => undefined, finish: () => undefined }) });
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return new Response(JSON.stringify({ code: "unauthenticated", message: "Sign in to continue.", hint: "Sign in.", requestId: "req-4", retryable: false }), { status: 401 });
    }));
    const [first, second] = await Promise.all([api("/api/settings", "PUT", { a: 1 }), api("/api/settings", "PUT", { a: 1 })]);
    expect(first.status).toBe(second.status);
    expect(calls).toBe(1);
    expect(notices[0]?.action?.label).toBe("Sign in");
  });

  it("can opt out of the automatic popup", async () => {
    setFeedbackBridge({ push: (notice) => notices.push(notice), progress: () => ({ update: () => undefined, finish: () => undefined }) });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "validation", message: "Check the form.", hint: "Fix it.", requestId: "", retryable: false }), { status: 400 })));
    await api("/api/profile", "PUT", {}, { silent: true });
    expect(notices).toHaveLength(0);
    void reportNotice;
  });
});
