const TRACKING = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
  "gclid", "fbclid", "mc_cid", "mc_eid", "igshid", "ref", "ref_src",
]);

export function foldKey(input: string): string {
  const url = new URL(input);
  url.hash = "";
  url.protocol = "https:";
  let host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) {
    host = host.slice(4);
  }
  url.hostname = host;
  url.port = "";
  let path = decodeURI(url.pathname);
  path = path.replace(/\/index\.html?$/i, "/");
  if (path.length > 1) {
    path = path.replace(/\/+$/, "");
  }
  if (path.length === 0) {
    path = "/";
  }
  url.pathname = path;
  const kept = [...url.searchParams.entries()].filter(([name]) => !TRACKING.has(name.toLowerCase()));
  kept.sort((left, right) => left[0] === right[0] ? left[1].localeCompare(right[1]) : left[0].localeCompare(right[0]));
  url.search = "";
  for (const [name, value] of kept) {
    url.searchParams.append(name, value);
  }
  return url.toString();
}

export function pathOf(input: string): string {
  try {
    const url = new URL(input);
    const path = `${url.pathname}${url.search}`;
    return path.length === 0 ? "/" : path;
  } catch {
    return input.slice(0, 200);
  }
}

export type FoldMember = { id: string; url: string; canonical: string | null };

export function clusterFolds(members: readonly FoldMember[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const next = parent.get(id) ?? id;
    if (next === id) {
      return id;
    }
    const root = find(next);
    parent.set(id, root);
    return root;
  };
  const unite = (left: string, right: string) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) {
      parent.set(b, a);
    }
  };
  for (const member of members) {
    parent.set(member.id, member.id);
  }
  const byKey = new Map<string, string>();
  for (const member of members) {
    let key = member.url;
    try {
      key = foldKey(member.url);
    } catch {
      key = member.url;
    }
    const existing = byKey.get(key);
    if (existing !== undefined) {
      unite(existing, member.id);
    } else {
      byKey.set(key, member.id);
    }
  }
  const canonicalOf = new Map<string, string>();
  for (const member of members) {
    if (member.canonical === null || member.canonical.length === 0) {
      continue;
    }
    try {
      canonicalOf.set(member.id, foldKey(member.canonical));
    } catch {
      continue;
    }
  }
  for (const left of members) {
    const leftKey = canonicalOf.get(left.id);
    if (leftKey === undefined) {
      continue;
    }
    for (const right of members) {
      if (left.id === right.id) {
        continue;
      }
      let rightFold = right.url;
      try {
        rightFold = foldKey(right.url);
      } catch {
        continue;
      }
      if (leftKey === rightFold && canonicalOf.get(right.id) === safeFold(left.url)) {
        unite(left.id, right.id);
      }
    }
  }
  const assigned = new Map<string, string>();
  for (const member of members) {
    const root = find(member.id);
    const group = members.filter((item) => find(item.id) === root);
    assigned.set(member.id, prefer(group));
  }
  return assigned;
}

function safeFold(input: string): string {
  try {
    return foldKey(input);
  } catch {
    return input;
  }
}

function prefer(group: readonly FoldMember[]): string {
  const keys = group.map((member) => safeFold(member.url));
  keys.sort((left, right) => {
    const leftIndex = /\/index\.html?$/i.test(left) ? 1 : 0;
    const rightIndex = /\/index\.html?$/i.test(right) ? 1 : 0;
    return leftIndex - rightIndex || left.length - right.length;
  });
  return keys[0] ?? safeFold(group[0]?.url ?? "/");
}
