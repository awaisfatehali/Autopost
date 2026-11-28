import { gunzipSync, inflateSync } from "node:zlib";
import http from "node:http";
import https from "node:https";

import { USER_AGENT } from "./limits";
import { approvedTarget, classifyAddress, sameSiteHost, selectAddress, type DenyReason } from "./policy";

export type RawResponse = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Uint8Array;
};

export type FetchHop = {
  url: string;
  status: number;
  contentType: string;
  body: Uint8Array;
  location: string | null;
  truncated: boolean;
  elapsedMs: number;
  ttfbMs: number;
  contentLength: number | null;
  headers: Record<string, string>;
};

export type FetchResult =
  | { ok: true; hops: FetchHop[]; finalUrl: string; offHost: string | null }
  | { ok: false; reason: DenyReason | "redirect" | "timeout" | "network"; url: string };

export async function safeGet(input: {
  url: string;
  seedHost: string;
  allowLoopback: boolean;
  maxBytes: number;
  maxRedirects: number;
  timeoutMs: number;
  lookup: (host: string) => Promise<readonly string[]>;
  method?: "GET" | "HEAD";
  request?: (url: URL, address: string) => Promise<RawResponse>;
}): Promise<FetchResult> {
  let current = input.url;
  const hops: FetchHop[] = [];
  for (let redirect = 0; redirect <= input.maxRedirects; redirect += 1) {
    const approved = approvedTarget(current, input.allowLoopback);
    if (!approved.ok) {
      return { ok: false, reason: approved.reason, url: current };
    }
    if (!sameSiteHost(input.seedHost, approved.url.hostname)) {
      return { ok: true, hops, finalUrl: current, offHost: current };
    }
    const literal = classifyAddress(approved.url.hostname, input.allowLoopback);
    let address = approved.url.hostname;
    if (literal !== "public") {
      let records: readonly string[] = [];
      try {
        records = await input.lookup(approved.url.hostname);
      } catch {
        return { ok: false, reason: "dns", url: current };
      }
      const selected = selectAddress(records, input.allowLoopback);
      if (!selected.ok) {
        return { ok: false, reason: selected.reason, url: current };
      }
      address = selected.address;
    }
    const started = Date.now();
    let response: RawResponse;
    const request = input.request ?? ((target: URL, pinned: string) => nodeRequest(target, pinned, input.timeoutMs, input.maxBytes, input.method ?? "GET"));
    try {
      response = await request(approved.url, address);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return { ok: false, reason: message === "timeout" ? "timeout" : "network", url: current };
    }
    if (response.body.byteLength > input.maxBytes) {
      return { ok: false, reason: "size", url: current };
    }
    const body = decodeBody(response, input.maxBytes);
    if (body.byteLength > input.maxBytes) {
      return { ok: false, reason: "size", url: current };
    }
    const location = header(response.headers, "location");
    const hop: FetchHop = {
      url: current,
      status: response.status,
      contentType: header(response.headers, "content-type") ?? "",
      body,
      location,
      truncated: false,
      elapsedMs: Date.now() - started,
      ttfbMs: Date.now() - started,
      contentLength: contentLengthOf(response.headers),
      headers: publicHeaders(response.headers),
    };
    hops.push(hop);
    if (response.status < 300 || response.status >= 400 || location === null) {
      return { ok: true, hops, finalUrl: current, offHost: null };
    }
    if (redirect === input.maxRedirects) {
      return { ok: false, reason: "redirect", url: current };
    }
    try {
      current = new URL(location, current).toString();
    } catch {
      return { ok: false, reason: "redirect", url: current };
    }
  }
  return { ok: false, reason: "redirect", url: current };
}

function nodeRequest(url: URL, address: string, timeoutMs: number, maxBytes: number, method: "GET" | "HEAD"): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request({
      protocol: url.protocol,
      hostname: address,
      servername: url.hostname,
      port: url.port.length > 0 ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method,
      headers: {
        host: url.host,
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-encoding": "gzip, deflate",
      },
      timeout: timeoutMs,
      rejectUnauthorized: true,
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes + 1) {
          res.destroy();
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) });
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("timeout", () => {
      req.destroy(new Error("timeout"));
    });
    req.on("error", reject);
    req.end();
  });
}

function decodeBody(response: RawResponse, maxBytes: number): Uint8Array {
  const encoding = header(response.headers, "content-encoding") ?? "";
  try {
    if (encoding.includes("gzip")) {
      return gunzipSync(response.body, { maxOutputLength: maxBytes });
    }
    if (encoding.includes("deflate")) {
      return inflateSync(response.body, { maxOutputLength: maxBytes });
    }
  } catch {
    return new Uint8Array();
  }
  return response.body;
}

const HEADER_ALLOW = ["cache-control", "x-robots-tag", "last-modified", "content-language", "content-encoding"];

function publicHeaders(headers: RawResponse["headers"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of HEADER_ALLOW) {
    const value = header(headers, name);
    if (value !== null) {
      out[name] = value.slice(0, 200);
    }
  }
  return out;
}

export async function safeHead(input: {
  url: string;
  allowLoopback: boolean;
  timeoutMs: number;
  lookup: (host: string) => Promise<readonly string[]>;
  request?: (url: URL, address: string) => Promise<RawResponse>;
}): Promise<number | null> {
  const approved = approvedTarget(input.url, input.allowLoopback);
  if (!approved.ok) {
    return null;
  }
  const literal = classifyAddress(approved.url.hostname, input.allowLoopback);
  let address = approved.url.hostname;
  if (literal !== "public") {
    let records: readonly string[] = [];
    try {
      records = await input.lookup(approved.url.hostname);
    } catch {
      return null;
    }
    const selected = selectAddress(records, input.allowLoopback);
    if (!selected.ok) {
      return null;
    }
    address = selected.address;
  }
  const request = input.request ?? ((target: URL, pinned: string) => nodeRequest(target, pinned, input.timeoutMs, 1024, "HEAD"));
  try {
    const response = await request(approved.url, address);
    return response.status;
  } catch {
    return null;
  }
}

function contentLengthOf(headers: RawResponse["headers"]): number | null {
  const raw = header(headers, "content-length");
  if (raw === null) {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function header(headers: RawResponse["headers"], name: string): string | null {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return typeof value === "string" ? value : null;
}
