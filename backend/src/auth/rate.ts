import { takeBucket, type Bucket } from "./lockout";

const buckets = new Map<string, Bucket>();

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const key = forwarded.length > 0 ? forwarded : "local";
  return key.slice(0, 80);
}

export function limitLogin(key: string, now = Date.now()): { ok: true } | { ok: false; retryAfterMs: number } {
  return takeBucket(buckets, key, now);
}
