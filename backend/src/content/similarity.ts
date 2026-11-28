export const NEAR_DUPLICATE = 0.82;
export const HIGH_OVERLAP = 0.55;
export const MIN_PAGE_WORDS = 300;
export const MIN_BLOG_WORDS = 600;
export const MIN_BLOG_SECTIONS = 4;
export const MAX_PAGES_PER_PULL = 3;

export type Similarity = { score: number; level: "ok" | "warn" | "block"; against: string | null; message: string };

export function wordCount(html: string): number {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return text.length === 0 ? 0 : text.split(" ").length;
}

export function similarityOf(candidate: string, pages: { url: string; text: string }[]): Similarity {
  const left = shingles(candidate);
  let best = 0;
  let against: string | null = null;
  for (const page of pages) {
    const score = jaccard(left, shingles(page.text));
    if (score > best) {
      best = score;
      against = page.url;
    }
  }
  const rounded = Math.round(best * 100) / 100;
  if (rounded >= NEAR_DUPLICATE) {
    return { score: rounded, level: "block", against, message: "This page is too close to an existing page. Write a different page or remove it." };
  }
  if (rounded >= HIGH_OVERLAP) {
    return { score: rounded, level: "warn", against, message: "This page overlaps an existing page. Check that it adds something new." };
  }
  return { score: rounded, level: "ok", against, message: "This page is distinct from the crawled pages." };
}

export function placeNameOnly(candidate: string, pages: { url: string; text: string }[], places: string[]): { url: string; message: string } | null {
  const names = places.map((place) => place.trim()).filter((place) => place.length > 1);
  if (names.length === 0) {
    return null;
  }
  const left = maskPlaces(candidate, names);
  for (const page of pages) {
    if (left.length > 0 && left === maskPlaces(page.text, names)) {
      return { url: page.url, message: "This page matches an existing page once the place name is swapped. Write a different page." };
    }
  }
  return null;
}

export function pageCap(count: number): string | null {
  return count > MAX_PAGES_PER_PULL ? `A pull request can add at most ${MAX_PAGES_PER_PULL} new pages.` : null;
}

function shingles(value: string, size = 5): Set<string> {
  const words = value.toLowerCase().replace(/<[^>]+>/g, " ").match(/[a-z0-9]+/g) ?? [];
  const set = new Set<string>();
  if (words.length < size) {
    if (words.length > 0) {
      set.add(words.join(" "));
    }
    return set;
  }
  for (let index = 0; index <= words.length - size; index += 1) {
    set.add(words.slice(index, index + size).join(" "));
  }
  return set;
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 && right.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const item of left) {
    if (right.has(item)) {
      shared += 1;
    }
  }
  return shared / (left.size + right.size - shared);
}

function maskPlaces(value: string, places: string[]): string {
  let text = value.toLowerCase().replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (const place of [...places].sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(place.toLowerCase(), " place ");
  }
  return text.replace(/\s+/g, " ").trim();
}
