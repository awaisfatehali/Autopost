export const LOGIN_LIMIT = 8;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOCK_AFTER = 5;
export const LOCK_MS = 15 * 60 * 1000;

export type Bucket = { count: number; resetAt: number };

export function takeBucket(buckets: Map<string, Bucket>, key: string, now: number): { ok: true } | { ok: false; retryAfterMs: number } {
  const current = buckets.get(key);
  if (current === undefined || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return { ok: true };
  }
  if (current.count >= LOGIN_LIMIT) {
    return { ok: false, retryAfterMs: current.resetAt - now };
  }
  current.count += 1;
  return { ok: true };
}

export function nextLock(attempts: number, now: Date): { attempts: number; lockUntil: Date | null } {
  const next = attempts + 1;
  if (next >= LOCK_AFTER) {
    return { attempts: next, lockUntil: new Date(now.getTime() + LOCK_MS) };
  }
  return { attempts: next, lockUntil: null };
}

export function lockActive(lockUntil: Date | null, now: Date): boolean {
  return lockUntil !== null && lockUntil.getTime() > now.getTime();
}
