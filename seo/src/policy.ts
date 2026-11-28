import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
blocked.addSubnet("0.0.0.0", 8, "ipv4");
blocked.addSubnet("10.0.0.0", 8, "ipv4");
blocked.addSubnet("100.64.0.0", 10, "ipv4");
blocked.addSubnet("127.0.0.0", 8, "ipv4");
blocked.addSubnet("169.254.0.0", 16, "ipv4");
blocked.addSubnet("172.16.0.0", 12, "ipv4");
blocked.addSubnet("192.0.0.0", 24, "ipv4");
blocked.addSubnet("192.0.2.0", 24, "ipv4");
blocked.addSubnet("192.168.0.0", 16, "ipv4");
blocked.addSubnet("198.18.0.0", 15, "ipv4");
blocked.addSubnet("198.51.100.0", 24, "ipv4");
blocked.addSubnet("203.0.113.0", 24, "ipv4");
blocked.addSubnet("224.0.0.0", 4, "ipv4");
blocked.addSubnet("240.0.0.0", 4, "ipv4");
blocked.addAddress("::", "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("ff00::", 8, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("64:ff9b::", 96, "ipv6");
blocked.addSubnet("100::", 64, "ipv6");

const DENIED_HOSTS = new Set(["localhost", "localhost.localdomain", "metadata.google.internal", "metadata.google.com"]);

export type DenyReason = "scheme" | "credentials" | "host" | "address" | "dns" | "size";

export function classifyAddress(address: string, allowLoopback: boolean): "public" | "denied" {
  const value = address.trim().toLowerCase();
  if (value.startsWith("::ffff:")) {
    return "denied";
  }
  const kind = isIP(value);
  if (kind === 0) {
    return "denied";
  }
  const family = kind === 4 ? "ipv4" : "ipv6";
  if (!blocked.check(value, family)) {
    return "public";
  }
  if (allowLoopback && (value === "::1" || value.startsWith("127."))) {
    return "public";
  }
  return "denied";
}

export function approvedTarget(raw: string, allowLoopback: boolean): { ok: true; url: URL } | { ok: false; reason: DenyReason } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "scheme" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "scheme" };
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return { ok: false, reason: "credentials" };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.length === 0 || host.includes("%") || DENIED_HOSTS.has(host) || host.endsWith(".localhost")) {
    return { ok: false, reason: "host" };
  }
  if (isIP(host) !== 0 && classifyAddress(host, allowLoopback) !== "public") {
    return { ok: false, reason: "address" };
  }
  return { ok: true, url };
}

export function selectAddress(addresses: readonly string[], allowLoopback: boolean): { ok: true; address: string } | { ok: false; reason: DenyReason } {
  if (addresses.length === 0) {
    return { ok: false, reason: "dns" };
  }
  if (addresses.some((address) => classifyAddress(address, allowLoopback) !== "public")) {
    return { ok: false, reason: "address" };
  }
  const first = addresses[0];
  return first === undefined ? { ok: false, reason: "dns" } : { ok: true, address: first };
}

export function sameSiteHost(seedHost: string, candidateHost: string): boolean {
  const left = bare(seedHost);
  const right = bare(candidateHost);
  return left.length > 0 && left === right;
}

function bare(host: string): string {
  const value = host.toLowerCase().replace(/\.$/, "");
  return value.startsWith("www.") ? value.slice(4) : value;
}
