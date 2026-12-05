import { describe, expect, it } from "vitest";

import { buildCrawlReport } from "./crawl-report";

describe("crawl report", () => {
  it("includes the summary and the issues, and escapes markup", () => {
    const html = buildCrawlReport({
      appName: "AutoPost AI",
      businessName: "Example <Site>",
      siteUrl: "https://example.com/home",
      crawledAt: "Tuesday, December 2, 2026",
      generatedAt: "December 5, 2026",
      headline: "2 pages need attention",
      summary: "We found 3 small improvements across 5 pages.",
      pages: 5,
      issues: 3,
      critical: 1,
      duration: "2m 4s",
      comparison: "1 fixed, 2 new",
      notes: ["70 addresses checked."],
      items: [
        {
          title: "Missing title <script>",
          severity: "attention",
          topic: "Titles and descriptions",
          why: "Pages need a title.",
          how: "Add a title.",
          pages: ["/", "/about"],
          seen: ["The home page title is empty."],
        },
      ],
    });

    expect(html).toContain("We found 3 small improvements across 5 pages.");
    expect(html).toContain("Missing title &lt;script&gt;");
    expect(html).toContain("Example &lt;Site&gt;");
    expect(html).toContain("Needs attention");
    expect(html).toContain("What the crawl saw");
    expect(html).not.toContain("<script>");
    expect(html).toContain("https://example.com/home");
  });
});
