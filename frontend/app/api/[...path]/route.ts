import { NextResponse } from "next/server";

import { loadFrontendEnv } from "../../../src/env";
import { cookieOptions, SESSION_COOKIE } from "../../../src/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function PUT(request: Request, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

async function proxy(request: Request, context: RouteContext): Promise<Response> {
  let env: ReturnType<typeof loadFrontendEnv>;
  try {
    env = loadFrontendEnv();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid environment.";
    return NextResponse.json({ error: { code: "CONFIG", message } }, { status: 500 });
  }
  const { path } = await context.params;
  if (path.some((part) => part.length === 0 || part === "." || part === ".." || part.includes("\\"))) {
    return NextResponse.json({ error: { code: "VALIDATION", message: "Request was rejected." } }, { status: 400 });
  }
  const incoming = new URL(request.url);
  const target = new URL(`/api/${path.join("/")}`, env.backendUrl);
  target.search = incoming.search;
  const headers = new Headers();
  headers.set("accept", request.headers.get("accept") ?? "application/json");
  headers.set("x-bff-secret", env.bffSecret);
  const requestedWith = request.headers.get("x-requested-with");
  if (requestedWith !== null) {
    headers.set("x-requested-with", requestedWith);
  }
  const origin = request.headers.get("origin");
  if (origin !== null) {
    headers.set("origin", origin);
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded !== null) {
    headers.set("x-forwarded-for", forwarded);
  }
  const token = readCookie(request.headers.get("cookie"));
  if (token !== null) {
    headers.set("authorization", `Bearer ${token}`);
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const contentType = request.headers.get("content-type");
  if (hasBody && contentType !== null) {
    headers.set("content-type", contentType);
  }
  const joined = path.join("/");
  const slowScan = joined === "scan";
  const slowFix = joined === "fixes/draft" || joined === "fixes/open" || joined === "fixes/merge";
  const slowRefresh = joined === "fixes/refresh";
  const slowList = joined === "fixes";
  const slowPublish = joined === "blog/publish" || joined === "pages/publish";
  const slowSocial = joined === "social/posts" || joined === "social/posts/publish" || joined === "autopost/due";
  const slowModel = joined === "blog/topics" || joined === "settings/test-ai" || slowFix || slowRefresh || slowScan || slowList || slowPublish || slowSocial;
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(slowSocial ? 110_000 : joined === "fixes/draft" ? 55_000 : slowModel ? 40_000 : 8_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    const login = path[0] === "auth" && path[1] === "login";
    const message = timedOut
      ? (login ? "Sign-in is taking too long. Check that the API and database are running." : slowScan ? "The repo scan is taking too long. Try again in a moment." : slowPublish ? "Preparing the draft is taking too long. Try again in a moment." : slowFix ? "Opening the pull request is taking too long. Try again in a moment." : slowRefresh ? "The pull request state is taking too long. Try again in a moment." : slowList ? "The fixes are taking too long. Try again in a moment." : slowModel ? "The model is taking too long. Wait a moment and try again." : "The API is taking too long. Check that it is running.")
      : "The API is unavailable.";
    return NextResponse.json({ code: "timeout", title: "This is taking too long", message, hint: "Try again in a moment.", requestId: "", retryable: true }, { status: 503 });
  }
  const responseType = upstream.headers.get("content-type") ?? "application/json";
  const bytes = await upstream.arrayBuffer();
  if (responseType.includes("application/json")) {
    const text = new TextDecoder().decode(bytes);
    let payload: Record<string, unknown> = {};
    if (text.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(text);
        payload = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
      } catch {
        return NextResponse.json({ error: { code: "INTERNAL", message: "The API response was invalid." } }, { status: 502 });
      }
    }
    const sessionToken = typeof payload.sessionToken === "string" ? payload.sessionToken : undefined;
    delete payload.sessionToken;
    const response = NextResponse.json(payload, { status: upstream.status, headers: { "cache-control": "no-store" } });
    if (sessionToken !== undefined && upstream.ok) {
      response.cookies.set(SESSION_COOKIE, sessionToken, cookieOptions(env.secureCookie));
    }
    if (path[0] === "auth" && path[1] === "logout" && upstream.ok) {
      response.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(env.secureCookie), maxAge: 0 });
    }
    return response;
  }
  return new NextResponse(bytes, {
    status: upstream.status,
    headers: { "content-type": responseType, "cache-control": "private, no-store" },
  });
}

function readCookie(header: string | null): string | null {
  const match = (header ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (match === undefined) {
    return null;
  }
  const value = decodeURIComponent(match.slice(SESSION_COOKIE.length + 1));
  return value.length === 0 ? null : value;
}
