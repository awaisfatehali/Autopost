import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

import { releaseDb } from "../db";
import { feedbackEntry, type FeedbackCode } from "./catalog";

const SECRET = /password|secret|token|authorization|apikey|api_key|private|cookie|prompt|messages|bearer /i;
const TECHNICAL = /econn|mongo|stack|json|token|at \S+\.\w+:\d+/i;

const CODE_BY_LEGACY: Record<string, FeedbackCode> = {
  VALIDATION: "validation",
  INVALID_LOGIN: "sign_in_failed",
  LOCKED: "sign_in_locked",
  UNAUTHENTICATED: "unauthenticated",
  FORBIDDEN: "forbidden",
  NOT_FOUND: "not_found",
  CONFLICT: "conflict",
  RATE_LIMIT: "rate_limited",
  CSRF: "csrf",
  UNAVAILABLE: "unreachable",
  INTERNAL: "internal",
  CONFIG: "internal",
};

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  void req;
  next();
}

export function normalizeErrors(_req: Request, res: Response, next: NextFunction): void {
  const send = res.json.bind(res);
  res.json = ((body: unknown) => {
    const shaped = shapeError(body, res.statusCode, String(res.locals.requestId ?? ""));
    return send(shaped ?? body);
  }) as Response["json"];
  next();
}

export function errorMiddleware(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const requestId = String(res.locals.requestId ?? "");
  const mapped = mapThrown(error);
  const name = error instanceof Error ? error.name : "Error";
  if (name.startsWith("Mongo")) {
    releaseDb();
  }
  process.stderr.write(`${JSON.stringify({ event: "api.error", requestId, code: mapped.code, name })}\n`);
  if (res.headersSent) {
    return;
  }
  const entry = feedbackEntry(mapped.code);
  res.status(mapped.status).json({
    code: mapped.code,
    title: entry.title,
    message: entry.message,
    hint: entry.next,
    requestId,
    retryable: entry.retryable,
  });
}

export function shapeError(body: unknown, status: number, requestId: string): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || !("error" in body)) {
    return null;
  }
  const error = body.error;
  if (typeof error !== "object" || error === null || !("message" in error) || typeof error.message !== "string") {
    return null;
  }
  const legacy = "code" in error && typeof error.code === "string" ? error.code : "INTERNAL";
  const code = codeFor(legacy, error.message, status);
  const entry = feedbackEntry(code);
  const details = "details" in error && typeof error.details === "string" ? error.details : "";
  const message = details.length > 0 && details.length <= 280 && !SECRET.test(details) && !TECHNICAL.test(details) ? details : plainMessage(error.message, entry.message);
  const fieldErrors = "fieldErrors" in error && isFieldErrors(error.fieldErrors) ? error.fieldErrors : undefined;
  const diff = "diff" in error && typeof error.diff === "string" ? error.diff : undefined;
  return {
    code,
    title: entry.title,
    message,
    hint: entry.next,
    ...(fieldErrors === undefined ? {} : { fieldErrors }),
    ...(diff === undefined ? {} : { diff }),
    requestId,
    retryable: entry.retryable || status === 429 || status >= 500,
  };
}

export function codeFor(legacy: string, message: string, status: number): FeedbackCode {
  const known = CODE_BY_LEGACY[legacy];
  const fromMessage = codeFromMessage(message);
  if (fromMessage !== null) {
    return fromMessage;
  }
  if (known !== undefined) {
    return known;
  }
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status === 503) return "unreachable";
  if (status >= 500) return "internal";
  return "validation";
}

function codeFromMessage(message: string): FeedbackCode | null {
  const text = message.toLowerCase();
  if (text.includes("session") && text.includes("end")) return "session_expired";
  if (text.includes("locked") || text.includes("too many sign-in")) return "sign_in_locked";
  if (text.includes("email or password") || text.includes("sign-in") || (text.includes("sign in") && text.includes("password"))) return "sign_in_failed";
  if (text.includes("private key")) return "github_key";
  if (text.includes("installation")) return "github_installation";
  if (text.includes("permission")) return "github_permission";
  if (text.includes("rate limit")) return "github_rate";
  if (text.includes("branch") && text.includes("not")) return "github_branch";
  if (text.includes("changed after")) return "github_stale";
  if (text.includes("repository") || text.includes("not found")) return text.includes("github") || text.includes("branch") ? "github_repo" : null;
  if (text.includes("scan") && text.includes("confirm")) return "scan_unconfirmed";
  if (text.includes("scan") && text.includes("out of date")) return "scan_stale";
  if (text.includes("mapping")) return "scan_mapping";
  if (text.includes("undone cleanly") || text.includes("cannot be undone")) return "fix_undo";
  if (text.includes("cap") || text.includes("too large") || text.includes("too many files")) return "fix_cap";
  if (text.includes("could not merge")) return "fix_merge";
  if (text.includes("robots")) return "crawl_robots";
  if (text.includes("already running")) return "crawl_running";
  if (text.includes("paused requests") || text.includes("quota")) return "ai_quota";
  if (text.includes("budget")) return "ai_budget";
  if (text.includes("model") && text.includes("time")) return "ai_timeout";
  if (text.includes("model") || text.includes("ai connection")) return "ai_output";
  if (text.includes("database")) return "database";
  if (text.includes("png") || text.includes("webp") || text.includes("jpeg")) return "upload_type";
  return null;
}

function plainMessage(message: string, fallback: string): string {
  if (SECRET.test(message) || TECHNICAL.test(message) || message.length > 280) {
    return fallback;
  }
  return message;
}

function mapThrown(error: unknown): { status: number; code: FeedbackCode } {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("Invalid environment:")) {
    return { status: 500, code: "internal" };
  }
  if (name.startsWith("Mongo") || /database/i.test(message)) {
    return { status: 503, code: "database" };
  }
  return { status: 500, code: "internal" };
}

function isFieldErrors(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((item) => typeof item === "string");
}
