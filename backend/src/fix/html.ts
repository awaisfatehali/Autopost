export function lineEnding(source: string): "\r\n" | "\n" {
  return source.includes("\r\n") ? "\r\n" : "\n";
}

export function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function insertInHead(source: string, tag: string, exists: RegExp): { ok: true; text: string } | { ok: false; reason: string } {
  if (exists.test(source)) {
    return { ok: false, reason: "That tag is already in the file." };
  }
  const head = /<\/head>/i.exec(source);
  if (head === null || head.index === undefined) {
    return { ok: false, reason: "The file has no head element." };
  }
  const nl = lineEnding(source);
  const indent = indentBefore(source, head.index);
  const text = `${source.slice(0, head.index)}${indent}${tag}${nl}${source.slice(head.index)}`;
  return { ok: true, text };
}

export function replaceTitle(source: string, title: string): { ok: true; text: string } | { ok: false; reason: string } {
  const safe = escapeHtml(title);
  const current = /<title\b[^>]*>[\s\S]*?<\/title>/i.exec(source);
  if (current !== null && current.index !== undefined) {
    const open = /<title\b[^>]*>/i.exec(current[0]);
    const tag = `${open?.[0] ?? "<title>"}${safe}</title>`;
    return { ok: true, text: source.slice(0, current.index) + tag + source.slice(current.index + current[0].length) };
  }
  return insertInHead(source, `<title>${safe}</title>`, /$^/);
}

export function replaceDescription(source: string, description: string): { ok: true; text: string } | { ok: false; reason: string } {
  const safe = escapeHtml(description);
  const tag = `<meta name="description" content="${safe}">`;
  const current = /<meta\b[^>]*name=["']description["'][^>]*>/i.exec(source);
  if (current !== null && current.index !== undefined) {
    return { ok: true, text: source.slice(0, current.index) + tag + source.slice(current.index + current[0].length) };
  }
  return insertInHead(source, tag, /$^/);
}

export function setImageAlt(source: string, alt: string): { ok: true; text: string } | { ok: false; reason: string } {
  const safe = escapeHtml(alt);
  const image = /<img\b(?![^>]*\balt=)[^>]*>/i.exec(source);
  if (image === null || image.index === undefined) {
    return { ok: false, reason: "No image is missing alternative text." };
  }
  const tag = image[0].replace(/>$/, ` alt="${safe}">`);
  return { ok: true, text: source.slice(0, image.index) + tag + source.slice(image.index + image[0].length) };
}

export function countScripts(source: string): { all: number; data: number } {
  const all = source.match(/<script\b/gi)?.length ?? 0;
  const data = source.match(/<script\b[^>]*type=["']application\/ld\+json["']/gi)?.length ?? 0;
  return { all, data };
}

function indentBefore(source: string, index: number): string {
  const lineStart = source.lastIndexOf("\n", index - 1) + 1;
  const sample = /<meta\b|<title\b|<link\b/i.exec(source.slice(0, index));
  if (sample === null || sample.index === undefined) {
    return "  ";
  }
  const start = source.lastIndexOf("\n", sample.index) + 1;
  return /^[ \t]*/.exec(source.slice(start, sample.index))?.[0] ?? source.slice(lineStart, index).match(/^[ \t]*/)?.[0] ?? "  ";
}
