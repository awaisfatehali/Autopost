import { slugFrom } from "./structure";

export type DraftShape = {
  title: string;
  description: string;
  slug: string;
  h1: string;
  outline: string[];
  bodyHtml: string;
  faq: { question: string; answer: string }[];
  imagePath: string | null;
  imageAlt: string | null;
};

export function truncatedJson(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || !trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return true;
  }
  let depth = 0;
  let quote = false;
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (char === "\"" && trimmed[index - 1] !== "\\") {
      quote = !quote;
    }
    if (quote) {
      continue;
    }
    if (char === "{") {
      depth += 1;
    }
    if (char === "}") {
      depth -= 1;
    }
  }
  return depth !== 0;
}

export function parseDraftShape(value: Record<string, unknown>): DraftShape | null {
  const title = text(value.title, 60);
  const description = text(value.description, 160);
  const h1 = text(value.h1, 120);
  const slug = typeof value.slug === "string" ? slugFrom(value.slug) : null;
  const bodyHtml = typeof value.bodyHtml === "string" ? value.bodyHtml.trim() : "";
  const outline = strings(value.outline, 12, 160);
  const faq = faqs(value.faq);
  const imagePath = value.imagePath === null || value.imagePath === undefined ? null : typeof value.imagePath === "string" ? value.imagePath.trim() : null;
  const imageAlt = value.imageAlt === null || value.imageAlt === undefined ? null : text(value.imageAlt, 160);
  if (title === null || description === null || h1 === null || slug === null || outline === null || faq === null || bodyHtml.length === 0) {
    return null;
  }
  if (bodyHtml.length > 40_000 || !balanced(bodyHtml)) {
    return null;
  }
  return { title, description, slug, h1, outline, bodyHtml, faq, imagePath: imagePath && imagePath.length > 0 ? imagePath : null, imageAlt };
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length <= max) {
    return trimmed;
  }
  const clipped = trimmed.slice(0, max).trim();
  return clipped.length > 0 ? clipped : null;
}

function strings(value: unknown, maxItems: number, maxLen: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) {
    return null;
  }
  const items: string[] = [];
  for (const item of value) {
    const line = text(item, maxLen);
    if (line === null) {
      return null;
    }
    items.push(line);
  }
  return items;
}

function balanced(html: string): boolean {
  if (/<[^>]*$/.test(html)) {
    return false;
  }
  for (const tag of ["p", "h1", "h2", "h3", "ul", "ol", "li", "a", "blockquote"]) {
    const open = html.match(new RegExp(`<${tag}\\b`, "gi"))?.length ?? 0;
    const close = html.match(new RegExp(`</${tag}>`, "gi"))?.length ?? 0;
    if (open !== close) {
      return false;
    }
  }
  return true;
}

function faqs(value: unknown): { question: string; answer: string }[] | null {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.length > 8) {
    return null;
  }
  const items: { question: string; answer: string }[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      return null;
    }
    const record = item as Record<string, unknown>;
    const question = text(record.question, 160);
    const answer = text(record.answer, 400);
    if (question === null || answer === null) {
      return null;
    }
    items.push({ question, answer });
  }
  return items;
}
