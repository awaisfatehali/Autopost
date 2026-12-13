export const GRAPH_VERSION = "v23.0";

export const FACEBOOK_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "business_management"];
export const INSTAGRAM_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "business_management", "instagram_basic", "instagram_content_publish"];

export type PageChoice = {
  pageId: string;
  pageName: string;
  pageToken: string;
  igUserId: string | null;
  igUsername: string | null;
};

export function loginUrl(appId: string, redirectUri: string, state: string, scopes: string[]): string {
  const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", scopes.join(","));
  url.searchParams.set("response_type", "code");
  return url.toString();
}

export function redirectUri(origin: string, network: "facebook" | "instagram" = "facebook"): string {
  const path = network === "instagram" ? "instagram" : "facebook";
  return `${origin}/api/social/${path}/callback`;
}

export async function exchangePages(input: {
  appId: string;
  appSecret: string;
  redirectUri: string;
  code: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; pages: PageChoice[] } | { ok: false; message: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const short = await tokenRequest(fetchImpl, {
    client_id: input.appId,
    client_secret: input.appSecret,
    redirect_uri: input.redirectUri,
    code: input.code,
  });
  if (!short.ok) {
    return short;
  }
  const long = await tokenRequest(fetchImpl, {
    grant_type: "fb_exchange_token",
    client_id: input.appId,
    client_secret: input.appSecret,
    fb_exchange_token: short.token,
  });
  if (!long.ok) {
    return long;
  }
  const listed = await graphGet(fetchImpl, "/me/accounts", long.token, { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" });
  if (!listed.ok) {
    return { ok: false, message: listed.message };
  }
  const data = Array.isArray(listed.value.data) ? listed.value.data : [];
  const pages = data.flatMap((item) => readPage(item));
  if (pages.length === 0) {
    return { ok: false, message: "That Facebook login has no Page you can post to." };
  }
  return { ok: true, pages };
}

export async function publishFacebook(input: {
  pageId: string;
  token: string;
  imageUrl: string;
  caption: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; id: string } | { ok: false; message: string; code: number }> {
  const sent = await graphPost(input.fetchImpl ?? fetch, `/${input.pageId}/photos`, input.token, {
    url: input.imageUrl,
    caption: input.caption,
    published: "true",
  });
  if (!sent.ok) {
    return sent;
  }
  return typeof sent.value.id === "string" ? { ok: true, id: sent.value.id } : { ok: false, message: "Facebook did not return the post.", code: 0 };
}

export async function publishInstagram(input: {
  igUserId: string;
  token: string;
  imageUrl: string;
  caption: string;
  fetchImpl?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}): Promise<{ ok: true; id: string } | { ok: false; message: string; code: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const container = await graphPost(fetchImpl, `/${input.igUserId}/media`, input.token, {
    image_url: input.imageUrl,
    caption: input.caption,
  });
  if (!container.ok) {
    return container;
  }
  const creationId = typeof container.value.id === "string" ? container.value.id : "";
  if (creationId.length === 0) {
    return { ok: false, message: "Instagram did not return a media container.", code: 0 };
  }
  const ready = await containerReady(fetchImpl, creationId, input.token, input.wait ?? delay);
  if (!ready.ok) {
    return ready;
  }
  const published = await graphPost(fetchImpl, `/${input.igUserId}/media_publish`, input.token, { creation_id: creationId });
  if (!published.ok) {
    return published;
  }
  return typeof published.value.id === "string" ? { ok: true, id: published.value.id } : { ok: false, message: "Instagram did not return the post.", code: 0 };
}

async function containerReady(fetchImpl: typeof fetch, creationId: string, token: string, wait: (ms: number) => Promise<void>): Promise<{ ok: true } | { ok: false; message: string; code: number }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const status = await graphGet(fetchImpl, `/${creationId}`, token, { fields: "status_code" });
    if (!status.ok) {
      return status;
    }
    if (status.value.status_code === "FINISHED" || status.value.status_code === undefined) {
      return { ok: true };
    }
    if (status.value.status_code === "ERROR" || status.value.status_code === "EXPIRED") {
      return { ok: false, message: "Instagram could not prepare the image.", code: 0 };
    }
    await wait(2000);
  }
  return { ok: false, message: "Instagram did not finish preparing the image.", code: 0 };
}

function readPage(value: unknown): PageChoice[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.access_token !== "string") {
    return [];
  }
  const ig = typeof row.instagram_business_account === "object" && row.instagram_business_account !== null ? row.instagram_business_account as Record<string, unknown> : null;
  return [{
    pageId: row.id,
    pageName: row.name.slice(0, 200),
    pageToken: row.access_token,
    igUserId: ig !== null && typeof ig.id === "string" ? ig.id : null,
    igUsername: ig !== null && typeof ig.username === "string" ? ig.username.slice(0, 80) : null,
  }];
}

async function tokenRequest(fetchImpl: typeof fetch, params: Record<string, string>): Promise<{ ok: true; token: string } | { ok: false; message: string }> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const result = await callGraph(fetchImpl, url, { method: "GET" });
  if (!result.ok) {
    return { ok: false, message: result.message };
  }
  return typeof result.value.access_token === "string" ? { ok: true, token: result.value.access_token } : { ok: false, message: "Meta did not return a connection." };
}

async function graphGet(fetchImpl: typeof fetch, path: string, token: string, params: Record<string, string>): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; message: string; code: number }> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set("access_token", token);
  return callGraph(fetchImpl, url, { method: "GET" });
}

async function graphPost(fetchImpl: typeof fetch, path: string, token: string, params: Record<string, string>): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; message: string; code: number }> {
  const body = new URLSearchParams(params);
  body.set("access_token", token);
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}${path}`);
  return callGraph(fetchImpl, url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
}

async function callGraph(fetchImpl: typeof fetch, url: URL, init: RequestInit): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; message: string; code: number }> {
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch {
    return { ok: false, message: "Meta could not be reached.", code: 0 };
  }
  const payload: unknown = await response.json().catch(() => null);
  if (typeof payload === "object" && payload !== null && "error" in payload) {
    const error = (payload as { error?: { message?: unknown; code?: unknown } }).error;
    const message = typeof error?.message === "string" ? error.message : "Meta rejected the request.";
    const code = typeof error?.code === "number" ? error.code : 0;
    return { ok: false, message, code };
  }
  if (!response.ok || typeof payload !== "object" || payload === null) {
    return { ok: false, message: "Meta rejected the request.", code: 0 };
  }
  return { ok: true, value: payload as Record<string, unknown> };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
