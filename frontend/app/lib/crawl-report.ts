export type ReportIssue = {
  title: string;
  severity: "attention" | "improvement";
  topic: string;
  why: string;
  how: string;
  pages: string[];
  seen: string[];
};

export type CrawlReportInput = {
  appName: string;
  businessName: string;
  siteUrl: string;
  crawledAt: string;
  generatedAt: string;
  headline: string;
  summary: string;
  pages: number;
  issues: number;
  critical: number;
  duration: string;
  comparison: string | null;
  notes: string[];
  items: ReportIssue[];
};

export function buildCrawlReport(input: CrawlReportInput): string {
  const site = safeHttpUrl(input.siteUrl);
  const critical = input.items.filter((item) => item.severity === "attention");
  const improvements = input.items.filter((item) => item.severity === "improvement");
  const siteLine = site === null
    ? esc(input.businessName)
    : `<a href="${esc(site)}">${esc(input.businessName)}</a>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(input.appName)} crawl report</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #f4f0e8;
    color: #1c1915;
    font-family: "Segoe UI", Helvetica, Arial, sans-serif;
    font-size: 15px;
    line-height: 1.5;
  }
  main { max-width: 880px; margin: 0 auto; padding: 32px 20px 64px; }
  header {
    background: #1e3f34;
    color: #f7f3eb;
    border-radius: 20px;
    padding: 32px;
    box-shadow: 0 18px 40px rgb(28 25 21 / 0.12);
  }
  .kicker { margin: 0 0 8px; color: #e3c27a; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
  h1 { margin: 0; font-size: 36px; line-height: 1.15; letter-spacing: -0.03em; }
  .site { margin: 12px 0 0; font-size: 18px; }
  header a { color: #f7f3eb; }
  .when { margin: 8px 0 0; color: #e4d8c8; }
  section { margin-top: 28px; }
  h2 { margin: 0 0 12px; font-size: 22px; letter-spacing: -0.02em; }
  .summary, .issue, .note {
    background: #fff;
    border: 1px solid #e3d9cc;
    border-radius: 16px;
    padding: 20px;
  }
  .headline { margin: 0 0 8px; font-size: 20px; }
  .summary p { margin: 0; }
  .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-top: 16px; }
  .stat { background: #fbf8f3; border-radius: 12px; padding: 12px; }
  .stat span { display: block; color: #4a433b; font-size: 13px; }
  .stat strong { display: block; margin-top: 4px; font-size: 28px; letter-spacing: -0.03em; }
  .compare { margin: 16px 0 0; color: #4a433b; }
  .notes { margin: 16px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
  .note { color: #4a433b; }
  .group { display: flex; flex-direction: column; gap: 12px; }
  .issue { border-left: 4px solid #8a6424; }
  .issue.is-critical { border-left-color: #8a4514; }
  .issue-top { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
  .badge { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px; font-weight: 700; }
  .is-critical .badge { background: #f8eadc; color: #8a4514; }
  .is-improve .badge { background: #f8f1e0; color: #8a6424; }
  .pages { color: #4a433b; font-size: 13px; white-space: nowrap; }
  h3 { margin: 10px 0 0; font-size: 18px; }
  .topic { margin: 4px 0 0; color: #4a433b; font-size: 13px; }
  .split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 12px; }
  .label { margin: 0; color: #4a433b; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
  .copy { margin: 4px 0 0; }
  ul.paths, ul.seen { margin: 8px 0 0; padding-left: 18px; }
  .empty { margin: 0; color: #4a433b; }
  footer { margin-top: 28px; color: #4a433b; font-size: 13px; }
  @media (max-width: 700px) {
    h1 { font-size: 28px; }
    .stats, .split { grid-template-columns: 1fr 1fr; }
    .issue-top { align-items: flex-start; flex-direction: column; }
  }
  @media print {
    body { background: #fff; }
    main { max-width: none; padding: 0; }
    header, .summary, .issue, .note { box-shadow: none; }
    .issue { break-inside: avoid; }
  }
</style>
</head>
<body>
<main>
  <header>
    <p class="kicker">${esc(input.appName)}</p>
    <h1>Crawl report</h1>
    <p class="site">${siteLine}</p>
    <p class="when">Crawled ${esc(input.crawledAt)}</p>
  </header>
  <section>
    <h2>Summary</h2>
    <div class="summary">
      <p class="headline">${esc(input.headline)}</p>
      <p>${esc(input.summary)}</p>
      <div class="stats">
        <div class="stat"><span>Pages scanned</span><strong>${input.pages}</strong></div>
        <div class="stat"><span>Issues found</span><strong>${input.issues}</strong></div>
        <div class="stat"><span>Critical</span><strong>${input.critical}</strong></div>
        <div class="stat"><span>Duration</span><strong>${esc(input.duration)}</strong></div>
      </div>
      ${input.comparison === null ? "" : `<p class="compare">${esc(input.comparison)}</p>`}
      ${input.notes.length === 0 ? "" : `<ul class="notes">${input.notes.map((note) => `<li class="note">${esc(note)}</li>`).join("")}</ul>`}
    </div>
  </section>
  <section>
    <h2>Issues</h2>
    ${input.items.length === 0 ? `<p class="empty">No issues were stored for this crawl.</p>` : `${issueGroup("Needs attention", critical)}${issueGroup("Improvements", improvements)}`}
  </section>
  <footer>
    <p>${esc(input.appName)} · Prepared ${esc(input.generatedAt)}</p>
    <p>This report uses the stored crawl. It only includes what that crawl found.</p>
  </footer>
</main>
</body>
</html>`;
}

export function downloadHtml(filename: string, html: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function issueGroup(title: string, items: ReportIssue[]): string {
  if (items.length === 0) return "";
  return `<h2>${esc(title)}</h2><div class="group">${items.map(issueCard).join("")}</div>`;
}

function issueCard(item: ReportIssue): string {
  const tone = item.severity === "attention" ? "is-critical" : "is-improve";
  const label = item.severity === "attention" ? "Critical" : "Improvement";
  const shown = item.pages.slice(0, 8);
  const extra = item.pages.length - shown.length;
  const pages = shown.length === 0
    ? ""
    : `<p class="label">Pages</p><ul class="paths">${shown.map((page) => `<li>${esc(page)}</li>`).join("")}${extra > 0 ? `<li>and ${extra} more</li>` : ""}</ul>`;
  const seen = item.seen.length === 0
    ? ""
    : `<p class="label">What the crawl saw</p><ul class="seen">${item.seen.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>`;
  return `<article class="issue ${tone}">
    <div class="issue-top"><span class="badge">${label}</span><span class="pages">${esc(pageLabel(item.pages.length))}</span></div>
    <h3>${esc(item.title)}</h3>
    <p class="topic">${esc(item.topic)}</p>
    <div class="split">
      <div><p class="label">What needs attention</p><p class="copy">${esc(item.why)}</p></div>
      <div><p class="label">How to fix it</p><p class="copy">${esc(item.how)}</p></div>
    </div>
    ${pages}
    ${seen}
  </article>`;
}

function pageLabel(count: number): string {
  return count === 1 ? "1 page" : `${count} pages`;
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}
