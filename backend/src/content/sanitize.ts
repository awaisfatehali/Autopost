const ALLOWED = new Set(["p", "h1", "h2", "h3", "ul", "ol", "li", "a", "strong", "em", "blockquote", "br", "img"]);

export function sanitizeHtml(source: string): string {
  const stripped = source
    .replace(/<(script|style|iframe|object|embed|form|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|form|noscript)\b[^>]*\/?>/gi, "");
  return stripped.replace(/<\/?([a-zA-Z0-9]+)(\s[^<>]*)?>/g, (whole, rawName: string, rawAttrs: string | undefined) => {
    const name = rawName.toLowerCase();
    if (!ALLOWED.has(name)) {
      return "";
    }
    if (whole.startsWith("</")) {
      return name === "br" || name === "img" ? "" : `</${name}>`;
    }
    if (name === "br") {
      return "<br>";
    }
    const attrs = rawAttrs ?? "";
    if (name === "a") {
      const href = safeHref(attr(attrs, "href"));
      return href === null ? "" : `<a href="${escapeAttr(href)}">`;
    }
    if (name === "img") {
      const src = safeImage(attr(attrs, "src"));
      if (src === null) {
        return "";
      }
      const alt = attr(attrs, "alt") ?? "";
      return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}">`;
    }
    return `<${name}>`;
  });
}

function stripControls(value: string): string {
  let out = "";
  for (const char of value.trim()) {
    const code = char.charCodeAt(0);
    if (code > 31 && code !== 127) {
      out += char;
    }
  }
  return out;
}

function attr(attrs: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attrs);
  return match?.[2] ?? match?.[3] ?? null;
}

function safeHref(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const href = stripControls(value).replace(/\s+/g, "");
  const lower = href.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || href.includes("..")) {
    return null;
  }
  if (/^https?:\/\//i.test(href)) {
    return href;
  }
  if (/^\/[A-Za-z0-9._~/-]*$/.test(href) || /^[A-Za-z0-9._~/-]+$/.test(href)) {
    return href;
  }
  return null;
}

function safeImage(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const src = value.trim();
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(src) || src.includes("..") || !/^\/?[A-Za-z0-9._/-]+$/.test(src)) {
    return null;
  }
  return src;
}

function escapeAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
