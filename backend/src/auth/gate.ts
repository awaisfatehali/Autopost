export type Role = "admin" | "viewer";

export type Access = "public" | "session" | "write" | "admin";

export const PAGE_ACCESS: Record<string, Access> = {
  "/login": "public",
  "/": "session",
  "/crawl": "session",
  "/fixes": "session",
  "/blog": "session",
  "/new-pages": "session",
  "/social": "session",
  "/profile": "session",
  "/settings": "session",
};

export const API_ACCESS: Record<string, Access> = {
  "POST /api/auth/login": "public",
  "POST /api/auth/logout": "session",
  "GET /api/auth/me": "session",
  "GET /api/profile": "session",
  "PUT /api/profile": "write",
  "POST /api/profile/logo": "write",
  "GET /api/profile/logo": "session",
  "POST /api/profile/target": "write",
  "GET /api/settings": "session",
  "PUT /api/settings": "write",
  "POST /api/settings/test-ai": "write",
  "GET /api/jobs": "session",
  "POST /api/jobs": "write",
  "GET /api/logs/audit": "admin",
  "GET /api/logs/usage": "admin",
  "GET /api/crawls": "session",
  "GET /api/crawls/current": "session",
  "POST /api/crawls": "write",
  "POST /api/crawls/cancel": "write",
  "GET /api/crawls/export": "session",
  "GET /api/crawls/page": "session",
  "GET /api/crawls/site": "session",
  "POST /api/crawls/explain": "write",
  "GET /api/profile/suggestions": "session",
  "POST /api/profile/suggestions/accept": "write",
  "POST /api/profile/robots": "write",
  "PUT /api/settings/crawl": "write",
  "GET /api/scan": "session",
  "POST /api/scan": "write",
  "POST /api/scan/confirm": "write",
  "GET /api/fixes": "session",
  "POST /api/fixes/draft": "write",
  "POST /api/fixes/approve": "write",
  "POST /api/fixes/open": "write",
  "POST /api/fixes/merge": "write",
  "POST /api/fixes/close": "write",
  "POST /api/fixes/undo": "write",
  "POST /api/fixes/refresh": "write",
  "POST /api/settings/test-github": "write",
  "GET /api/blog": "session",
  "POST /api/blog/topics": "write",
  "POST /api/blog/drafts": "write",
  "PUT /api/blog/drafts": "write",
  "POST /api/blog/publish": "write",
  "GET /api/pages": "session",
  "GET /api/pages/suggestions": "session",
  "POST /api/pages/drafts": "write",
  "PUT /api/pages/drafts": "write",
  "POST /api/pages/publish": "write",
  "GET /api/social": "session",
  "GET /api/social/facebook/start": "session",
  "GET /api/social/facebook/callback": "session",
  "GET /api/social/instagram/start": "session",
  "GET /api/social/instagram/callback": "session",
  "POST /api/social/account/choose": "write",
  "POST /api/social/account/disconnect": "write",
  "POST /api/social/posts": "write",
  "POST /api/social/posts/publish": "write",
  "GET /api/social/media/:imageId": "public",
  "POST /api/autopost/due": "write",
};

export function canMutate(role: Role): boolean {
  return role === "admin";
}

export function pageGate(pathname: string, signedIn: boolean): "allow" | "login" {
  const access = PAGE_ACCESS[pathname] ?? "session";
  if (access === "public") {
    return "allow";
  }
  return signedIn ? "allow" : "login";
}

export type Precheck =
  | { ok: true }
  | { ok: false; status: 401 | 403; code: "UNAUTHENTICATED" | "FORBIDDEN" | "CSRF" };

export function sessionPrecheck(input: {
  method: string;
  access: Access;
  role: Role | null;
  csrfOk: boolean;
}): Precheck {
  if (input.access === "public") {
    return input.csrfOk ? { ok: true } : { ok: false, status: 403, code: "CSRF" };
  }
  if (input.role === null) {
    return { ok: false, status: 401, code: "UNAUTHENTICATED" };
  }
  const writing = input.method !== "GET" && input.method !== "HEAD";
  if (writing && !input.csrfOk) {
    return { ok: false, status: 403, code: "CSRF" };
  }
  if ((input.access === "write" || input.access === "admin") && !canMutate(input.role)) {
    return { ok: false, status: 403, code: "FORBIDDEN" };
  }
  return { ok: true };
}
