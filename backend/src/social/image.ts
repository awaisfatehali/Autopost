const MAX_BYTES = 7_000_000;

async function loadSharp(): Promise<typeof import("sharp")> {
  return import("sharp");
}

export async function brandJpeg(jpeg: Buffer, headline: string, logo: Buffer | null): Promise<Buffer> {
  try {
    const { default: sharp } = await loadSharp();
    const base = sharp(jpeg);
    const meta = await base.metadata();
    const width = meta.width ?? 1080;
    const height = meta.height ?? 1350;
    const layers: { input: Buffer; left: number; top: number }[] = [];
    if (logo !== null && logo.length > 0) {
      const mark = await sharp(logo, { failOn: "none" }).resize(140, 140, { fit: "inside" }).png().toBuffer();
      const sized = await sharp(mark).metadata();
      const markWidth = sized.width ?? 140;
      const markHeight = sized.height ?? 140;
      const pad = 12;
      layers.push({ input: Buffer.from(`<svg width="${markWidth + pad * 2}" height="${markHeight + pad * 2}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" rx="12" fill="#ffffff"/></svg>`), left: 28, top: 28 });
      layers.push({ input: mark, left: 28 + pad, top: 28 + pad });
    }
    const line = headline.trim();
    if (line.length > 0) {
      const lines = wrapLine(line, 28).slice(0, 2);
      const barHeight = 28 + lines.length * 44;
      const text = lines.map((row, index) => `<text x="36" y="${46 + index * 44}" fill="#ffffff" font-family="Arial, sans-serif" font-size="32" font-weight="700">${escapeXml(row)}</text>`).join("");
      layers.push({ input: Buffer.from(`<svg width="${width}" height="${barHeight}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="rgba(20,24,22,0.72)"/>${text}</svg>`), left: 0, top: Math.max(0, height - barHeight) });
    }
    if (layers.length === 0) {
      return jpeg;
    }
    const out = await base.composite(layers).jpeg({ quality: 85 }).toBuffer();
    return out.length > 0 ? out : jpeg;
  } catch {
    return jpeg;
  }
}

function wrapLine(value: string, width: number): string[] {
  const words = value.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let row = "";
  for (const word of words) {
    const next = row.length === 0 ? word : `${row} ${word}`;
    if (next.length > width && row.length > 0) {
      lines.push(row);
      row = word;
    } else {
      row = next;
    }
  }
  if (row.length > 0) {
    lines.push(row);
  }
  return lines;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
