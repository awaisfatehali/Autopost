import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { clientNotices } from "./client-notices";
import { autoCloseMs, detailText, dismissCurrent, emptyFeedback, escapeCloses, popupLive, popupRole, pushNotice, validationTitle, type FeedbackItem } from "./feedback-queue";

const catalogText = readFileSync(path.resolve("..", "backend", "src", "feedback", "catalog.ts"), "utf8");

function item(partial: Partial<FeedbackItem> & Pick<FeedbackItem, "kind" | "title" | "message">): FeedbackItem {
  return { id: partial.id ?? partial.title, ...partial };
}

describe("feedback queue", () => {
  it("shows one popup, merges identical notices, and caps the queue", () => {
    let state = emptyFeedback();
    state = pushNotice(state, item({ kind: "info", title: "One", message: "First" }));
    state = pushNotice(state, item({ kind: "info", title: "One", message: "First" }));
    expect(state.queue).toHaveLength(0);
    state = pushNotice(state, item({ kind: "warning", title: "Two", message: "Second" }));
    state = pushNotice(state, item({ kind: "warning", title: "Three", message: "Third" }));
    state = pushNotice(state, item({ kind: "warning", title: "Four", message: "Fourth" }));
    state = pushNotice(state, item({ kind: "warning", title: "Five", message: "Fifth" }));
    state = pushNotice(state, item({ kind: "warning", title: "Six", message: "Sixth" }));
    expect(state.current?.title).toBe("One");
    expect(state.queue.length).toBeLessThanOrEqual(4);
  });

  it("replaces a success with an error and auto-closes only success and info", () => {
    const replaced = pushNotice(
      { current: item({ kind: "success", title: "Saved", message: "Done" }), queue: [] },
      item({ kind: "error", title: "Failed", message: "Try again" }),
    );
    expect(replaced.current?.kind).toBe("error");
    expect(autoCloseMs(item({ kind: "success", title: "Saved", message: "Done" }))).toBe(3000);
    expect(autoCloseMs(item({ kind: "success", title: "Open", message: "Done", action: { label: "View pull request", href: "https://github.com/o/r/pull/1" } }))).toBeNull();
    expect(autoCloseMs(item({ kind: "error", title: "Failed", message: "Stay" }))).toBeNull();
    expect(autoCloseMs(item({ kind: "confirm", title: "Sure?", message: "Check" }))).toBeNull();
  });

  it("assigns roles and keeps Escape off destructive confirms", () => {
    expect(popupRole("error")).toBe("alertdialog");
    expect(popupRole("confirm")).toBe("alertdialog");
    expect(popupRole("success")).toBe("status");
    expect(popupLive("success")).toBe("polite");
    expect(popupLive("info")).toBe("polite");
    expect(escapeCloses(item({ kind: "confirm", title: "Close?", message: "It closes", destructive: true }))).toBe(false);
    expect(escapeCloses(item({ kind: "error", title: "Failed", message: "Stay" }))).toBe(true);
  });

  it("copies only the code and reference", () => {
    const text = detailText(item({ kind: "error", title: "Failed", message: "secret hunter2", code: "internal", requestId: "req-9" }));
    expect(text).toContain("internal");
    expect(text).toContain("req-9");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("secret");
  });

  it("names a validation summary and advances the queue", () => {
    expect(validationTitle(3)).toBe("Please fix 3 things");
    const next = dismissCurrent({
      current: item({ kind: "info", title: "Now", message: "Here" }),
      queue: [item({ kind: "info", title: "Later", message: "There" })],
    });
    expect(next.current?.title).toBe("Later");
  });
});

describe("client notices match the catalog", () => {
  it("uses the same sentences as the server catalog", () => {
    for (const [code, notice] of Object.entries(clientNotices)) {
      expect(catalogText).toContain(`message: "${notice.message}"`);
      expect(catalogText).toContain(code);
    }
  });
});

describe("coverage inventory", () => {
  it("records a current outcome for every action", () => {
    const doc = readFileSync(path.resolve("..", "docs", "feedback-coverage.md"), "utf8");
    const rows = doc.split("\n").filter((line) => line.startsWith("| ") && !line.includes("---") && !line.includes("Action"));
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      const cells = row.split("|").map((cell) => cell.trim()).filter((cell) => cell.length > 0);
      expect(cells[0]?.length).toBeGreaterThan(0);
      expect(cells[3]).toMatch(/popup|download|drawer|Field/i);
    }
  });
});

describe("popup placement", () => {
  it("centers the dialog and respects a narrow phone width", () => {
    const css = readFileSync(path.resolve("app", "ui.css"), "utf8");
    expect(css).toContain("dialog.feedback-dialog");
    expect(css).toContain("margin: auto");
    expect(css).toContain("max-width: 440px");
    expect(css).toContain("max-width: 360px");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
