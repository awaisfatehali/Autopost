import { lookup } from "node:dns/promises";

import type { AppEnv } from "../env";
import { parseRobots, safeGet } from "../../../seo/src/index";

export async function fetchPublicPage(url: string, get: (target: string) => Promise<{ status: number; text: string } | null>): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "That address is not a URL." };
  }
  const robots = await get(new URL("/robots.txt", parsed.origin).toString());
  if (robots !== null && robots.status >= 200 && robots.status < 300) {
    const policy = parseRobots(robots.text);
    if (!policy.allows(parsed.pathname)) {
      return { ok: false, reason: "robots.txt disallows that page." };
    }
  }
  const page = await get(url);
  if (page === null || page.status >= 400) {
    return { ok: false, reason: "That page could not be fetched." };
  }
  return { ok: true, text: page.text };
}

export function publicFetcher(env: AppEnv): (url: string) => Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  return (url: string) => fetchPublicPage(url, async (target) => {
    let host: string;
    try {
      host = new URL(target).hostname;
    } catch {
      return null;
    }
    const result = await safeGet({
      url: target,
      seedHost: host,
      allowLoopback: env.allowLoopback,
      maxBytes: 500_000,
      maxRedirects: 2,
      timeoutMs: 8_000,
      lookup: (name) => lookup(name, { all: true, family: 4 }).then((rows) => rows.map((row) => row.address)),
    });
    if (!result.ok) {
      return null;
    }
    const hop = result.hops.at(-1);
    if (hop === undefined) {
      return null;
    }
    return { status: hop.status, text: new TextDecoder().decode(hop.body) };
  });
}
