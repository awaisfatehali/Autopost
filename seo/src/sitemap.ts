export type SitemapDocument = { kind: "index" | "urlset"; locs: string[] };

export function readSitemapDocument(xml: string): SitemapDocument {
  const locs: string[] = [];
  const pattern = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let match = pattern.exec(xml);
  while (match !== null) {
    const value = decode(match[1] ?? "");
    if (value.length > 0) {
      locs.push(value);
    }
    match = pattern.exec(xml);
  }
  return { kind: /<sitemapindex\b/i.test(xml) ? "index" : "urlset", locs };
}

function decode(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'")
    .trim();
}
