export type RobotsPolicy = {
  allows(pathname: string): boolean;
  sitemaps: string[];
  blocksSite: boolean;
  crawlDelayMs: number | null;
};

export function parseRobots(body: string, agent = "clientseobot"): RobotsPolicy {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[]; crawlDelayMs: number | null }[] = [];
  const sitemaps: string[] = [];
  let agents: string[] = [];
  let rules: { allow: boolean; path: string }[] = [];
  let crawlDelayMs: number | null = null;
  let started = false;
  const flush = () => {
    if (agents.length > 0) {
      groups.push({ agents, rules, crawlDelayMs });
    }
    agents = [];
    rules = [];
    crawlDelayMs = null;
    started = false;
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (line.length === 0 || !line.includes(":")) {
      continue;
    }
    const name = line.slice(0, line.indexOf(":")).trim().toLowerCase();
    const value = line.slice(line.indexOf(":") + 1).trim();
    if (name === "user-agent") {
      if (started) {
        flush();
      }
      agents.push(value.toLowerCase());
      continue;
    }
    if (name === "sitemap" && value.length > 0) {
      sitemaps.push(value);
      continue;
    }
    if (name === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) {
        crawlDelayMs = Math.min(5_000, Math.round(seconds * 1000));
      }
      continue;
    }
    if (name === "allow" || name === "disallow") {
      started = true;
      if (value.length > 0) {
        rules.push({ allow: name === "allow", path: value });
      }
    }
  }
  flush();
  const specific = groups.find((group) => group.agents.includes(agent));
  const star = groups.find((group) => group.agents.includes("*"));
  const chosen = specific ?? star ?? { agents: ["*"], rules: [], crawlDelayMs: null };
  return {
    sitemaps,
    crawlDelayMs: chosen.crawlDelayMs,
    blocksSite: chosen.rules.some((rule) => !rule.allow && rule.path === "/") && !chosen.rules.some((rule) => rule.allow && (rule.path === "/" || rule.path === "")),
    allows(pathname: string) {
      let winner: { allow: boolean; path: string } | null = null;
      for (const rule of chosen.rules) {
        if (!pathname.startsWith(rule.path)) {
          continue;
        }
        if (winner === null || rule.path.length > winner.path.length || (rule.path.length === winner.path.length && rule.allow)) {
          winner = rule;
        }
      }
      return winner === null ? true : winner.allow;
    },
  };
}
