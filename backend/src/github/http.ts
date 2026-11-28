export type GithubResponse = { status: number; headers: Record<string, string>; body: unknown };

export type GithubTransport = (input: { method: string; path: string; body?: unknown }) => Promise<GithubResponse>;

export type GithubFailure = { ok: false; code: "rate_limited" | "forbidden" | "not_found" | "unavailable" | "rejected"; message: string };

export function failureOf(response: GithubResponse): GithubFailure | null {
  const remaining = response.headers["x-ratelimit-remaining"];
  const retry = response.headers["retry-after"];
  const limited = response.status === 429 || (response.status === 403 && (remaining === "0" || (retry !== undefined && retry.length > 0)));
  if (limited) {
    return { ok: false, code: "rate_limited", message: "GitHub is rate limiting requests. Wait and try again." };
  }
  if (response.status === 401) {
    return { ok: false, code: "forbidden", message: "GitHub rejected the installation. Reinstall the app and save the new installation id." };
  }
  if (response.status === 403) {
    return { ok: false, code: "forbidden", message: "The installation is missing permission. Grant Contents and Pull requests write, then try again." };
  }
  if (response.status === 404) {
    const detail = typeof response.body === "object" && response.body !== null && "message" in response.body && typeof response.body.message === "string" ? response.body.message : "";
    if (detail === "Integration not found") {
      return { ok: false, code: "not_found", message: "GitHub did not find this app. Use the App ID from the GitHub App settings page. It is a different number from the installation id." };
    }
    return { ok: false, code: "not_found", message: "That repository or branch was not found. Check the owner, name, and that the fix branch still exists." };
  }
  if (response.status === 502 || response.status === 503) {
    return { ok: false, code: "unavailable", message: "GitHub did not respond. Try again in a moment." };
  }
  if (response.status >= 400) {
    return { ok: false, code: "rejected", message: "GitHub did not accept the request." };
  }
  return null;
}

export function retryAfterMs(headers: Record<string, string>): number {
  const header = headers["retry-after"] ?? "";
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0 && header.length > 0) {
    return Math.min(seconds * 1000, 2_000);
  }
  return 1_000;
}

export function repoPath(owner: string, repo: string, rest: string): string {
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(owner) || !/^[A-Za-z0-9._-]{1,100}$/.test(repo) || owner.includes("..") || repo.includes("..")) {
    throw new Error("The repository owner or name is not valid.");
  }
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${rest}`;
}
