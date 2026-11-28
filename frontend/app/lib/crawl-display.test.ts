import { describe, expect, it } from "vitest";
import { foldKey as crawlerFoldKey } from "../../../seo/src/fold";

import { menuStep } from "./crawl-display";
import {
  aliasNote,
  foldKey,
  crawlPhase,
  fixableFindings,
  foldPageRows,
  friendlyWhen,
  historyWhen,
  pageStatus,
  plural,
  queuedIsStale,
  relativeSitePath,
  sinceLabel,
  siteBasePath,
  summaryLine,
  verb,
} from "./crawl-display";

const zone = "Asia/Karachi";
const now = new Date("2026-11-24T12:14:00.000Z");

describe("crawl display", () => {
  it("pluralizes counts and verbs", () => {
    expect(plural(1, "page")).toBe("1 page");
    expect(plural(5, "page")).toBe("5 pages");
    expect(verb(1, "shows", "show")).toBe("shows");
    expect(verb(2, "shows", "show")).toBe("show");
    expect(aliasNote(6, 5)).toBe("6 addresses checked. 1 of them shows the same page as another.");
    expect(aliasNote(7, 5)).toBe("7 addresses checked. 2 of them show the same page as another.");
    expect(aliasNote(5, 5)).toBeNull();
  });

  it("formats times in the settings timezone", () => {
    const sameDay = friendlyWhen("2026-11-24T12:14:00.000Z", now, zone);
    expect(sameDay.label).toBe("today at 5:14 PM");
    expect(sameDay.ago).toBe("just now");
    expect(sameDay.exact).toContain("2026");
    expect(friendlyWhen("2026-11-24T10:14:00.000Z", now, zone).ago).toBe("2 hours ago");
    expect(friendlyWhen("2026-11-23T12:14:00.000Z", now, zone).label).toBe("yesterday at 5:14 PM");
    expect(historyWhen("2026-11-24T12:14:00.000Z", now, zone)).toBe("Today, 5:14 PM");
    expect(sinceLabel("2026-11-24T09:32:00.000Z", now, zone)).toBe("since your crawl at 2:32 PM");
    expect(sinceLabel("2026-11-20T09:32:00.000Z", now, zone)).toBe("since your crawl on Nov 20");
  });

  it("strips a shared base path and keeps a root site", () => {
    expect(siteBasePath(["/Autopost_test", "/Autopost_test/about.html"])).toBe("/Autopost_test");
    expect(relativeSitePath("/Autopost_test/about.html", "/Autopost_test")).toBe("/about.html");
    expect(relativeSitePath("/Autopost_test", "/Autopost_test")).toBe("/");
    expect(siteBasePath(["/", "/about.html"])).toBe("");
  });

  it("folds index.html into its directory under a base path", () => {
    const rows = foldPageRows([
      page("/Autopost_test/index.html", "https://awais.github.io/Autopost_test/index.html"),
      page("/Autopost_test/", "https://awais.github.io/Autopost_test/"),
      page("/Autopost_test/docs/index.html", "https://awais.github.io/Autopost_test/docs/index.html"),
      page("/Autopost_test/docs/", "https://awais.github.io/Autopost_test/docs/"),
      page("/Autopost_test/about.html", "https://awais.github.io/Autopost_test/about.html"),
    ]);
    expect(rows).toHaveLength(3);
    const home = rows.find((row) => row.displayPath === "/");
    const docs = rows.find((row) => row.displayPath === "/docs");
    expect(home?.aliases).toContain("/index.html");
    expect(docs?.aliases).toContain("/docs/index.html");
    expect(rows.filter((row) => row.displayPath === "/")).toHaveLength(1);
    const sample = "https://awais.github.io/Autopost_test/docs/index.html?utm_source=ad";
    expect(foldKey(sample)).toBe(crawlerFoldKey(sample));
  });

  it("counts fixable findings and describes each page state", () => {
    expect(fixableFindings(["viewport.missing", "heading.missing-h1", "title.missing"])).toBe(2);
    expect(pageStatus(1, 4).label).toBe("Needs attention");
    expect(pageStatus(0, 3).label).toBe("3 improvements");
    expect(pageStatus(0, 1).label).toBe("1 improvement");
    expect(pageStatus(0, 0).label).toBe("Good");
    expect(summaryLine({ pages: 5, improvements: 32, attention: 0, fixable: 12, scanReady: true })).toBe(
      "Your site looks healthy. We found 32 small improvements across 5 pages, and 12 of them can be fixed in one click.",
    );
    expect(summaryLine({ pages: 5, improvements: 2, attention: 0, fixable: 2, scanReady: false })).toContain("once GitHub is connected");
  });

  it("moves through the export menu from the keyboard", () => {
    expect(menuStep(0, "ArrowDown", 3).index).toBe(1);
    expect(menuStep(0, "ArrowUp", 3).index).toBe(2);
    expect(menuStep(1, "Home", 3).index).toBe(0);
    expect(menuStep(0, "End", 3).index).toBe(2);
    expect(menuStep(1, "Escape", 3).close).toBe(true);
  });

  it("flags a queued run that has waited more than two minutes", () => {
    expect(queuedIsStale("queued", "2026-11-24T12:11:00.000Z", now)).toBe(true);
    expect(queuedIsStale("queued", "2026-11-24T12:13:00.000Z", now)).toBe(false);
    expect(queuedIsStale("running", "2026-11-24T12:00:00.000Z", now)).toBe(false);
    expect(queuedIsStale("queued", null, now)).toBe(false);
  });

  it("names the empty, running, failed, and first-crawl states", () => {
    expect(crawlPhase(null)).toBe("empty");
    expect(crawlPhase(run("running", null, false))).toBe("running");
    expect(crawlPhase(run("queued", null, false))).toBe("running");
    expect(crawlPhase(run("failed", "failed", false))).toBe("failed");
    expect(crawlPhase(run("cancelled", null, false))).toBe("cancelled");
    expect(crawlPhase(run("completed", "robots", false))).toBe("robots");
    expect(crawlPhase(run("completed", "page_limit", false))).toBe("limit");
    expect(crawlPhase(run("completed", "timeout", false))).toBe("timeout");
    expect(crawlPhase(run("completed", null, true))).toBe("first");
    expect(crawlPhase(run("completed", null, false))).toBe("ready");
  });
});

function page(path: string, finalUrl: string) {
  return {
    path,
    requestedPath: path,
    finalUrl,
    foldKey: finalUrl,
    title: "Page",
    status: 200,
    html: true,
    fileKind: "page" as const,
    via: "link",
    canonical: null,
  };
}

function run(status: string, stopReason: string | null, baseline: boolean) {
  return {
    status,
    stopReason,
    comparison: { baseline, previousFinishedAt: baseline ? null : "2026-11-23T12:14:00.000Z" },
  };
}
