const PAGE_ACCESS: Record<string, "public" | "session"> = {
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

export function pageGate(pathname: string, signedIn: boolean): "allow" | "login" {
  const access = PAGE_ACCESS[pathname] ?? "session";
  if (access === "public") {
    return "allow";
  }
  return signedIn ? "allow" : "login";
}
