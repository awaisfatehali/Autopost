const TEXT = new Set(["title.missing", "title.empty", "title.too-long", "title.too-short", "title.duplicate", "description.missing", "description.empty", "description.too-long", "description.too-short", "description.duplicate"]);
const MECHANICAL = new Set(["twitter.missing", "og.missing", "viewport.missing", "language.missing", "canonical.missing", "canonical.elsewhere", "structured-data.missing", "heading.skipped-level", "url.alias", "file.robots-missing", "file.sitemap-missing"]);
const MODEL = new Set(["content.thin", "image.alt-missing", "file.llms-missing"]);

export function fixKind(ruleId: string): "mechanical" | "text" | "model" | "manual" {
  if (TEXT.has(ruleId)) {
    return "text";
  }
  if (MODEL.has(ruleId)) {
    return "model";
  }
  if (MECHANICAL.has(ruleId)) {
    return "mechanical";
  }
  return "manual";
}

export function shipAction(ruleId: string, state: string | null, scanReady: boolean): { kind: "ship" | "manual" | "done" | "blocked"; label: string } {
  if (fixKind(ruleId) === "manual") {
    return { kind: "manual", label: "Fix manually" };
  }
  if (state === "pr_open") {
    return { kind: "done", label: "Pull request open" };
  }
  if (state === "merged" || state === "reverted") {
    return { kind: "done", label: state === "merged" ? "Merged" : "Undo" };
  }
  if (!scanReady && state === null) {
    return { kind: "blocked", label: "Run and confirm the repo scan first." };
  }
  return { kind: "ship", label: "Accept and merge" };
}

export function fixAction(ruleId: string, scanReady: boolean, scanMessage: string): { kind: "fix" | "manual" | "blocked"; label: string } {
  if (fixKind(ruleId) === "manual") {
    return { kind: "manual", label: "Fix manually" };
  }
  if (!scanReady) {
    return { kind: "blocked", label: scanMessage.length > 0 ? scanMessage : "Run and confirm the repo scan first." };
  }
  return { kind: "fix", label: "Fix it" };
}

export function textLimit(ruleId: string): number {
  return ruleId.startsWith("title.") ? 60 : ruleId.startsWith("description.") ? 160 : 200;
}
