import { createSign } from "node:crypto";

import type { AppEnv } from "../env";
import { retryAfterMs, type GithubTransport } from "./http";
import { validInstallationId } from "./names";

const API = "https://api.github.com";

type CachedToken = { token: string; expiresAt: number };
const tokens = new Map<string, CachedToken>();

export async function installationTransport(env: AppEnv, installationId: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true; transport: GithubTransport } | { ok: false; message: string }> {
  if (env.githubAppId === null || env.githubPrivateKey === null) {
    return { ok: false, message: "Add the GitHub App id and private key on the server." };
  }
  if (!validInstallationId(installationId)) {
    return { ok: false, message: "Save the GitHub installation id on the client profile." };
  }
  const minted = await mint(env.githubAppId, env.githubPrivateKey, installationId, fetchImpl);
  if (!minted.ok) {
    return { ok: false, message: minted.message };
  }
  const token = minted.token;
  const transport: GithubTransport = async (call) => githubCall(fetchImpl, token, call);
  return { ok: true, transport };
}

export async function appTransport(env: AppEnv, fetchImpl: typeof fetch = fetch): Promise<{ ok: true; transport: GithubTransport } | { ok: false; message: string }> {
  if (env.githubAppId === null || env.githubPrivateKey === null) {
    return { ok: false, message: "Add the GitHub App id and private key on the server." };
  }
  let jwt: string;
  try {
    jwt = signAppJwt(env.githubAppId, env.githubPrivateKey);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "The GitHub App private key is not valid." };
  }
  const transport: GithubTransport = async (call) => githubCall(fetchImpl, jwt, call);
  return { ok: true, transport };
}

export function signAppJwt(appId: string, privateKey: string, now = Date.now()): string {
  const seconds = Math.floor(now / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: appId }));
  try {
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${payload}`);
    return `${header}.${payload}.${signer.sign(privateKey).toString("base64url")}`;
  } catch {
    throw new Error("The GitHub App private key is not valid.");
  }
}

export function resetTokenCache(): void {
  tokens.clear();
}

async function mint(appId: string, privateKey: string, installationId: string, fetchImpl: typeof fetch): Promise<{ ok: true; token: string } | { ok: false; message: string }> {
  const cached = tokens.get(installationId);
  if (cached !== undefined && cached.expiresAt - Date.now() > 60_000) {
    return { ok: true, token: cached.token };
  }
  let jwt: string;
  try {
    jwt = signAppJwt(appId, privateKey);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "The GitHub App private key is not valid." };
  }
  const response = await githubRequest(fetchImpl, `${API}/app/installations/${installationId}/access_tokens`, {
    method: "POST",
    headers: appHeaders(jwt),
  }, false);
  if (!response.ok) {
    return { ok: false, message: "GitHub did not accept the app credentials. Check the app id, the private key, and the installation id." };
  }
  const body: unknown = await response.json().catch(() => null);
  const token = typeof body === "object" && body !== null && "token" in body && typeof body.token === "string" ? body.token : "";
  const expires = typeof body === "object" && body !== null && "expires_at" in body && typeof body.expires_at === "string" ? Date.parse(body.expires_at) : Date.now() + 50 * 60 * 1000;
  if (token.length === 0) {
    return { ok: false, message: "GitHub did not return an installation token." };
  }
  tokens.set(installationId, { token, expiresAt: Number.isNaN(expires) ? Date.now() + 50 * 60 * 1000 : expires });
  return { ok: true, token };
}

async function githubCall(fetchImpl: typeof fetch, credential: string, call: { method: string; path: string; body?: unknown }): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
  const response = await githubRequest(fetchImpl, `${API}${call.path}`, {
    method: call.method,
    headers: {
      ...appHeaders(credential),
      ...(call.body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: call.body === undefined ? undefined : JSON.stringify(call.body),
  }, call.method === "GET");
  const text = await response.text();
  return { status: response.status, headers: Object.fromEntries(response.headers.entries()), body: text.length === 0 ? {} : parse(text) };
}

async function githubRequest(fetchImpl: typeof fetch, url: string, init: RequestInit, retry: boolean): Promise<Response> {
  const parsed = new URL(url);
  if (parsed.origin !== API) {
    throw new Error("GitHub requests stay on api.github.com.");
  }
  const send = async (): Promise<Response> => {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(8_000) });
    } catch {
      return new Response(JSON.stringify({ message: "GitHub did not respond." }), { status: 503, headers: { "content-type": "application/json" } });
    }
  };
  let attempt = 0;
  let response = await send();
  while (retry && attempt < 2 && (response.status === 429 || response.status === 403)) {
    attempt += 1;
    await delay(retryAfterMs(Object.fromEntries(response.headers.entries())));
    response = await send();
  }
  return response;
}

function appHeaders(credential: string): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${credential}`,
    "user-agent": "client-seo",
    "x-github-api-version": "2022-11-28",
  };
}

function base64Url(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
