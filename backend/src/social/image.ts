const MAX_BYTES = 7_000_000;

async function loadSharp(): Promise<typeof import("sharp")> {
  return import("sharp");
}

export async function toFeedJpeg(input: Buffer): Promise<{ ok: true; jpeg: Buffer } | { ok: false; message: string }> {
  try {
    const { default: sharp } = await loadSharp();
    const image = sharp(input, { failOn: "none", limitInputPixels: 40_000_000 }).rotate();
    const meta = await image.metadata();
    const square = meta.width !== undefined && meta.height !== undefined && Math.abs(meta.width - meta.height) / Math.max(meta.width, meta.height) < 0.08;
    const jpeg = await image.resize(1080, square ? 1080 : 1350, { fit: "cover", position: "centre" }).jpeg({ quality: 85 }).toBuffer();
    if (jpeg.length === 0 || jpeg.length > MAX_BYTES) {
      return { ok: false, message: "The image is too large to publish." };
    }
    return { ok: true, jpeg };
  } catch {
    return { ok: false, message: "The image could not be prepared." };
  }
}

export async function generateJpeg(input: {
  apiKey: string;
  baseUrl: string;
  model: string;
  prompt: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; jpeg: Buffer } | { ok: false; message: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const portrait = await requestImage(fetchImpl, input, "1024x1536");
  const fetched = portrait.ok ? portrait : await requestImage(fetchImpl, input, "1024x1024");
  if (!fetched.ok) {
    return fetched;
  }
  return toFeedJpeg(fetched.bytes);
}

async function requestImage(fetchImpl: typeof fetch, input: { apiKey: string; baseUrl: string; model: string; prompt: string }, size: string): Promise<{ ok: true; bytes: Buffer } | { ok: false; message: string }> {
  let response: Response;
  try {
    response = await fetchImpl(`${input.baseUrl.replace(/\/+$/, "")}/images/generations`, {
      method: "POST",
      headers: { authorization: `Bearer ${input.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: input.model, prompt: input.prompt, size, n: 1 }),
      signal: AbortSignal.timeout(28_000),
    });
  } catch {
    return { ok: false, message: "The image could not be generated." };
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    return { ok: false, message: imageFailure(payload) };
  }
  const row = record(payload)?.data;
  const first = Array.isArray(row) ? record(row[0]) : null;
  if (first === null) {
    return { ok: false, message: "The image could not be generated." };
  }
  if (typeof first.b64_json === "string" && first.b64_json.length > 0) {
    return { ok: true, bytes: Buffer.from(first.b64_json, "base64") };
  }
  if (typeof first.url === "string" && /^https:\/\//i.test(first.url)) {
    return downloadImage(fetchImpl, first.url);
  }
  return { ok: false, message: "The image could not be generated." };
}

export async function downloadImage(fetchImpl: typeof fetch, url: string): Promise<{ ok: true; bytes: Buffer } | { ok: false; message: string }> {
  if (!/^https:\/\//i.test(url)) {
    return { ok: false, message: "The image could not be prepared." };
  }
  let response: Response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
  } catch {
    return { ok: false, message: "The image could not be prepared." };
  }
  if (!response.ok) {
    return { ok: false, message: "The image could not be prepared." };
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 12_000_000) {
    return { ok: false, message: "The image is too large to publish." };
  }
  return { ok: true, bytes };
}

function imageFailure(payload: unknown): string {
  const message = record(record(payload)?.error)?.message;
  if (typeof message === "string" && /does not exist/i.test(message)) {
    return "The image model is not available.";
  }
  return "The image could not be generated.";
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
}
