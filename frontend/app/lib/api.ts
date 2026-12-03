import { clientNotices } from "./client-notices";
import { reportNotice, reportProgress, type BridgeNotice } from "./feedback-bridge";

export type ApiSuccess = { title: string; message: string; next?: string; href?: string; actionLabel?: string };

export type ApiOptions = {
  silent?: boolean;
  timeoutMs?: number;
  success?: ApiSuccess;
  progress?: string;
};

export type ApiResult = { status: number; data: unknown; ok: boolean };

const inflight = new Map<string, Promise<ApiResult>>();

export async function api(path: string, method: "GET" | "POST" | "PUT", body?: unknown, options?: ApiOptions): Promise<ApiResult> {
  if (method !== "GET") {
    const key = `${method} ${path}`;
    const current = inflight.get(key);
    if (current !== undefined) {
      return current;
    }
    const run = request(path, method, body, options);
    inflight.set(key, run);
    void run.finally(() => inflight.delete(key));
    return run;
  }
  return request(path, method, body, options);
}

async function request(path: string, method: "GET" | "POST" | "PUT", body?: unknown, options?: ApiOptions): Promise<ApiResult> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const failure = noticeFrom(clientNotices.unreachable, "unreachable", "");
    if (options?.silent !== true) reportNotice(failure);
    return { status: 0, data: failureBody(failure), ok: false };
  }
  const working = options?.progress ? reportProgress(options.progress) : null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 40_000);
  try {
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      signal: controller.signal,
      headers: {
        accept: "application/json",
        "x-requested-with": "seo",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data: unknown = await response.json().catch(() => null);
    const ok = response.ok;
    if (!ok && options?.silent !== true) {
      reportNotice(failureNotice(data, response.status, path));
    } else if (ok && options?.success !== undefined) {
      reportNotice({
        kind: "success",
        title: options.success.title,
        message: options.success.message,
        next: options.success.next,
        action: options.success.href ? { label: options.success.actionLabel ?? "Open", href: options.success.href } : undefined,
      });
    }
    return { status: response.status, data, ok };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    const source = timedOut ? clientNotices.timeout : clientNotices.unreachable;
    const failure = noticeFrom(source, timedOut ? "timeout" : "unreachable", "");
    if (options?.silent !== true) reportNotice(failure);
    return { status: 0, data: failureBody(failure), ok: false };
  } finally {
    clearTimeout(timer);
    working?.finish();
  }
}

export function errorMessage(data: unknown, fallback: string): string {
  const notice = readFailure(data);
  return notice?.message ?? fallback;
}

function failureNotice(data: unknown, status: number, path: string): BridgeNotice {
  if (status === 401 && !path.endsWith("/auth/login")) {
    return {
      ...noticeFrom(clientNotices.session_expired, "session_expired", requestIdOf(data)),
      action: { label: "Sign in", href: "/login" },
    };
  }
  const parsed = readFailure(data);
  if (parsed !== null) {
    const kind = status >= 500 ? "error" : "warning";
    return {
      kind,
      title: parsed.title,
      message: parsed.message,
      next: parsed.hint,
      code: parsed.code,
      requestId: parsed.requestId,
    };
  }
  return noticeFrom(clientNotices.internal, "internal", "");
}

function readFailure(data: unknown): { code: string; title: string; message: string; hint: string; requestId: string } | null {
  if (typeof data !== "object" || data === null) {
    return null;
  }
  const record = data as Record<string, unknown>;
  if (typeof record.message === "string" && typeof record.code === "string") {
    return {
      code: record.code,
      title: typeof record.title === "string" ? record.title : "Check this and try again",
      message: record.message,
      hint: typeof record.hint === "string" ? record.hint : "Try again.",
      requestId: typeof record.requestId === "string" ? record.requestId : "",
    };
  }
  const nested = record.error;
  if (typeof nested === "object" && nested !== null && "message" in nested && typeof nested.message === "string") {
    const error = nested as { code?: unknown; message: string };
    return {
      code: typeof error.code === "string" ? error.code : "internal",
      title: "Check this and try again",
      message: error.message,
      hint: "Try again.",
      requestId: "",
    };
  }
  return null;
}

function noticeFrom(source: { title: string; message: string; next: string }, code: string, requestId: string) {
  return { kind: "error" as const, title: source.title, message: source.message, next: source.next, code, requestId };
}

function failureBody(notice: { code?: string; message: string; next?: string; requestId?: string; title: string }) {
  return { code: notice.code ?? "internal", title: notice.title, message: notice.message, hint: notice.next ?? "", requestId: notice.requestId ?? "", retryable: true };
}

function requestIdOf(data: unknown): string {
  if (typeof data === "object" && data !== null && "requestId" in data && typeof data.requestId === "string") {
    return data.requestId;
  }
  return "";
}
