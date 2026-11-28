import { cookies } from "next/headers";
import { redirect } from "next/navigation";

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
  const email = body.user.email;
  return <Shell email={email}>{children}</Shell>;
}

function isUser(value: unknown): value is { user: { email: string } } {
  return typeof value === "object" && value !== null && "user" in value && typeof value.user === "object" && value.user !== null && "email" in value.user && typeof value.user.email === "string";
}
