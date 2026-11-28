import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { Role } from "./gate";

export const SESSION_COOKIE = "seo_session";
export const SESSION_MS = 12 * 60 * 60 * 1000;

export type SessionUser = {
  sessionId: string;
  adminId: string;
  email: string;
  role: Role;
  expiresAt: Date;
};

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

export function tokensMatch(token: string, secret: string, stored: string): boolean {
  const actual = Buffer.from(hashToken(token, secret));
  const expected = Buffer.from(stored);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function cookieOptions(secure: boolean): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MS / 1000,
  };
}
