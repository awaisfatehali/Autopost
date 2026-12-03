import { escapeHtml, insertInHead, lineEnding, replaceDescription, replaceTitle } from "../fix/html";
import { preferredUrl } from "../fix/fixers";

export function fillTemplate(template: string, input: {
  title: string;
  description: string;
  h1: string;
  bodyHtml: string;
  canonical: string;
  jsonLd: string;
  imagePath: string | null;
  imageAlt: string | null;
}): string {
  const titled = replaceTitle(template, input.title);
  let text = titled.ok ? titled.text : template;
  const described = replaceDescription(text, input.description);
  text = described.ok ? described.text : text;
  text = replaceH1(text, input.h1);
  text = replaceRegion(text, input.bodyHtml, input.h1, input.description);
  const canonical = insertInHead(text, `<link rel="canonical" href="${escapeHtml(input.canonical)}">`, /rel=["'][^"']*canonical/i);
  text = canonical.ok ? canonical.text : text;
  const og = insertInHead(text, `<meta property="og:title" content="${escapeHtml(input.title)}">`, /property=["']og:title["']/i);
  text = og.ok ? og.text : text;
  const twitter = insertInHead(text, `<meta name="twitter:card" content="summary">`, /name=["']twitter:card["']/i);
  text = twitter.ok ? twitter.text : text;
  if (input.imagePath !== null) {
    const image = insertInHead(text, `<meta property="og:image" content="${escapeHtml(input.imagePath)}">`, /property=["']og:image["']/i);
    text = image.ok ? image.text : text;
  }
  const data = insertInHead(text, `<script type="application/ld+json">${input.jsonLd}</script>`, /application\/ld\+json/i);
  return data.ok ? data.text : text;
}

export function jsonLd(input: { title: string; description: string; canonical: string; businessName: string; siteUrl: string; faq: { question: string; answer: string }[] }): string {
  const graph: Record<string, unknown>[] = [
    { "@type": "Article", headline: input.title, description: input.description, url: input.canonical, author: { "@type": "Organization", name: input.businessName, url: input.siteUrl } },
  ];
  if (input.faq.length > 0) {
    graph.push({ "@type": "FAQPage", mainEntity: input.faq.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })) });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
}

export function insertBlogEntry(source: string, href: string, label: string, detail: { summary?: string; meta?: string; month?: string; day?: string } = {}): string {
  const cleaned = dropNavLink(source, label);
  const list = /<div\b[^>]*class="[^"]*\bpost-list\b[^"]*"[^>]*>/i.exec(cleaned);
  if (list?.index !== undefined) {
    const footerAt = /<footer\b/i.exec(cleaned)?.index ?? cleaned.length;
    const listed = cleaned.slice(list.index, footerAt);
    const plain = `href="${escapeHtml(href)}"`;
    const anchored = `href="${escapeHtml(articleHref(href))}"`;
    if (listed.includes(plain) || listed.includes(anchored)) {
      return cleaned;
    }
    const nl = lineEnding(cleaned);
    const card = postCard(href, label, detail, `${indentOf(cleaned, /<div\b[^>]*class="[^"]*\bpost-list\b/i)}  `, nl);
    const start = list.index + list[0].length;
    return `${cleaned.slice(0, start)}${nl}${card}${cleaned.slice(start)}`;
  }
  const nl = lineEnding(cleaned);
  const close = listClose(cleaned);
  if (close !== null) {
    const indent = indentAt(cleaned, close) || "  ";
    const item = `${indent}<li><a href="${escapeHtml(articleHref(href))}">${escapeHtml(label)}</a></li>${nl}`;
    return `${cleaned.slice(0, close)}${item}${cleaned.slice(close)}`;
  }
  const main = /<\/main>/i.exec(cleaned);
  if (main?.index !== undefined) {
    const item = `  <li><a href="${escapeHtml(articleHref(href))}">${escapeHtml(label)}</a></li>${nl}`;
    return `${cleaned.slice(0, main.index)}${item}${cleaned.slice(main.index)}`;
  }
  return cleaned;
}

export function insertSitemapEntry(source: string, loc: string): string {
  if (!/<\/urlset>/i.test(source)) {
    return source;
  }
  const nl = lineEnding(source);
  const indent = indentOf(source, /<\/urlset>/i) || "  ";
  const entry = `${indent}<url><loc>${escapeHtml(loc)}</loc></url>${nl}`;
  return source.replace(/<\/urlset>/i, `${entry}</urlset>`);
}

export function pageUrl(siteUrl: string, filePath: string, contentRoot: string): string {
  return preferredUrl(siteUrl, filePath, contentRoot);
}

export function rewriteRelativeUrls(html: string, templatePath: string, outputPath: string): string {
  const fromDir = templatePath.split("/").slice(0, -1);
  const toDir = outputPath.split("/").slice(0, -1);
  const rewrite = (url: string): string => {
    const value = url.trim();
    if (value.length === 0 || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(value)) {
      return url;
    }
    const stack: string[] = [];
    for (const part of [...fromDir, ...value.split("/")]) {
      if (part.length === 0 || part === ".") {
        continue;
      }
      if (part === "..") {
        stack.pop();
      } else {
        stack.push(part);
      }
    }
    let shared = 0;
    while (shared < toDir.length && toDir[shared] === stack[shared]) {
      shared += 1;
    }
    const relative = [...toDir.slice(shared).map(() => ".."), ...stack.slice(shared)].join("/");
    return relative.length === 0 ? "." : relative;
  };
  return html
    .replace(/\b(src|href)="([^"]*)"/gi, (_match, attr: string, url: string) => `${attr}="${rewrite(url)}"`)
    .replace(/url\((['"]?)([^"')]+)\1\)/gi, (_match, quote: string, url: string) => `url(${quote}${rewrite(url.trim())}${quote})`);
}

function articleHref(href: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.includes("#")) {
    return href;
  }
  return `${href}#article`;
}

function markArticle(openTag: string): string {
  if (/\bid="article"/.test(openTag)) {
    return openTag;
  }
  return openTag.replace(/<([a-z0-9]+)\b/i, '<$1 id="article" style="scroll-margin-top:84px"');
}

function replaceH1(source: string, h1: string): string {
  const current = /<h1\b[^>]*>[\s\S]*?<\/h1>/i.exec(source);
  if (current?.index === undefined) {
    return source;
  }
  const open = /<h1\b[^>]*>/i.exec(current[0])?.[0] ?? "<h1>";
  return source.slice(0, current.index) + open + escapeHtml(h1) + "</h1>" + source.slice(current.index + current[0].length);
}

function replaceRegion(source: string, body: string, h1: string, lead: string): string {
  const region = /<(article|main)\b[^>]*>/i.exec(source);
  if (region?.index !== undefined) {
    const close = new RegExp(`</${region[1]}>`, "i").exec(source.slice(region.index));
    if (close?.index !== undefined) {
      const end = region.index + close.index;
      const nl = lineEnding(source);
      return `${source.slice(0, region.index)}${markArticle(region[0])}${nl}${body}${nl}${source.slice(end)}`;
    }
  }
  const nav = /<\/nav>/i.exec(source);
  const footer = /<footer\b/i.exec(source);
  if (nav?.index === undefined || footer?.index === undefined || footer.index <= nav.index) {
    return source;
  }
  const between = source.slice(nav.index + nav[0].length, footer.index);
  const hero = /<section\b[^>]*class="[^"]*\bpage-hero\b[^"]*"[^>]*>/i.exec(between);
  const section = /<section\b[^>]*class="[^"]*\bsection\b[^"]*"[^>]*>/i.exec(between);
  const prose = /<div\b[^>]*class="[^"]*\bprose\b[^"]*"[^>]*>/i.exec(between);
  const nl = lineEnding(source);
  const block = hero !== null && section !== null && prose !== null
    ? [hero[0], `<h1>${escapeHtml(h1)}</h1>`, `<p>${escapeHtml(lead)}</p>`, "</section>", section[0], markArticle(prose[0]), body, "</div>", "</section>"].join(nl)
    : body;
  return `${source.slice(0, nav.index + nav[0].length)}${nl}${block}${nl}${source.slice(footer.index)}`;
}

function postCard(href: string, label: string, detail: { summary?: string; meta?: string; month?: string; day?: string }, indent: string, nl: string): string {
  const inner = `${indent}  `;
  const deep = `${inner}  `;
    const link = escapeHtml(articleHref(href));
  const title = escapeHtml(label);
  const summary = detail.summary === undefined || detail.summary.length === 0 ? "" : `${nl}${deep}<p>${escapeHtml(detail.summary)}</p>`;
  return [
    `${indent}<article class="post-card">`,
    `${inner}<div class="post-kicker">`,
    `${deep}<span>${escapeHtml(detail.month ?? "")}</span>`,
    `${deep}<strong>${escapeHtml(detail.day ?? "")}</strong>`,
    `${inner}</div>`,
    `${inner}<div class="post-body">`,
    `${deep}<div class="post-meta">${escapeHtml(detail.meta ?? "New guide")}</div>`,
    `${deep}<h2><a href="${link}">${title}</a></h2>${summary}`,
    `${deep}<a class="read-more" href="${link}">Read the guide</a>`,
    `${inner}</div>`,
    `${indent}</article>`,
  ].join(nl);
}

function dropNavLink(source: string, label: string): string {
  const end = /<\/nav>/i.exec(source);
  if (end?.index === undefined) {
    return source;
  }
  const safe = escapeHtml(label).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const head = source.slice(0, end.index).replace(new RegExp(`\\r?\\n[ \\t]*<li>\\s*<a href="[^"]*">${safe}</a>\\s*</li>`, "i"), "");
  return head + source.slice(end.index);
}

function listClose(source: string): number | null {
  const nav = /<\/nav>/i.exec(source);
  const start = nav?.index === undefined ? 0 : nav.index + nav[0].length;
  const close = /<\/ul>/i.exec(source.slice(start));
  return close?.index === undefined ? null : start + close.index;
}

function indentOf(source: string, pattern: RegExp): string {
  const match = pattern.exec(source);
  return match?.index === undefined ? "" : indentAt(source, match.index);
}

function indentAt(source: string, index: number): string {
  const lineStart = source.lastIndexOf("\n", index - 1) + 1;
  return source.slice(lineStart, index).replace(/[^\t ]/g, "");
}
