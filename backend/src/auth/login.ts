import type { Role } from "./gate";
import { lockActive, nextLock } from "./lockout";
import { verifyPassword } from "./password";
import { hashToken, newSessionToken, SESSION_MS } from "./session";

export type AdminRecord = {
  adminId: string;
  email: string;
  passwordHash: string;
  role: Role;
  failedLoginAttempts: number;
  lockUntil: Date | null;
};

export type AdminStore = {
  findByEmail(email: string): Promise<AdminRecord | null>;
  saveFailure(adminId: string, attempts: number, lockUntil: Date | null): Promise<void>;
  saveSuccess(adminId: string, at: Date): Promise<void>;
  createSession(input: { sessionId: string; tokenHash: string; adminId: string; email: string; role: Role; expiresAt: Date }): Promise<void>;
};

export type LoginResult =
  | { ok: true; token: string; email: string; role: Role }
  | { ok: false; status: 401 | 423; code: "INVALID_LOGIN" | "LOCKED"; message: string };

export async function loginWith(store: AdminStore, input: {
  email: string;
  password: string;
  secret: string;
  now: Date;
}): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();
  const admin = email.length === 0 ? null : await store.findByEmail(email);
  if (admin !== null && lockActive(admin.lockUntil, input.now)) {
    return { ok: false, status: 423, code: "LOCKED", message: "This account is temporarily locked. Try again later." };
  }
  const match = admin !== null && await verifyPassword(input.password, admin.passwordHash);
  if (admin === null || !match) {
    if (admin !== null) {
      const locked = nextLock(admin.failedLoginAttempts, input.now);
      await store.saveFailure(admin.adminId, locked.attempts, locked.lockUntil);
    }
    return { ok: false, status: 401, code: "INVALID_LOGIN", message: "The email or password is wrong." };
  }
  await store.saveSuccess(admin.adminId, input.now);
  const token = newSessionToken();
  await store.createSession({
    sessionId: crypto.randomUUID(),
    tokenHash: hashToken(token, input.secret),
    adminId: admin.adminId,
    email: admin.email,
    role: admin.role,
    expiresAt: new Date(input.now.getTime() + SESSION_MS),
  });
  return { ok: true, token, email: admin.email, role: admin.role };
}
