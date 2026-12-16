import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { type WorkspaceRole } from "../components/role";
import { Shell } from "../components/shell";
import { loadFrontendEnv } from "../../src/env";
import { SESSION_COOKIE } from "../../src/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const env = loadFrontendEnv();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value ?? "";
  if (token.length === 0) {
    redirect("/login");
  }
  let response: Response;
  try {
    response = await fetch(new URL("/api/auth/me", env.backendUrl), {
      headers: { accept: "application/json", authorization: `Bearer ${token}`, "x-bff-secret": env.bffSecret },
      cache: "no-store",
    });
  } catch {
    return <p className="main">The API is unavailable.</p>;
  }
  if (response.status === 401) {
    redirect("/login");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isUser(body)) {
    return <p className="main">The API is unavailable.</p>;
  }
  return <Shell email={body.user.email} role={body.user.role}>{children}</Shell>;
}

function isUser(value: unknown): value is { user: { email: string; role: WorkspaceRole } } {
  if (typeof value !== "object" || value === null || !("user" in value)) return false;
  const user = value.user;
  if (typeof user !== "object" || user === null || !("email" in user) || !("role" in user)) return false;
  return typeof user.email === "string" && (user.role === "admin" || user.role === "viewer");
}
