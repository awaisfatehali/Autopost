import { countScripts } from "./html";

export function validatePatch(before: string, after: string, ruleId: string): string | null {
  if (after.includes("<script") && scriptGrew(before, after, ruleId)) {
    return "The change introduced a script. It was rejected.";
  }
  if (ruleId.startsWith("title.")) {
    const count = after.match(/<title\b/gi)?.length ?? 0;
    if (count !== 1) {
      return "The page must have exactly one title.";
    }
    const text = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(after)?.[1]?.trim() ?? "";
    if (text.length === 0 || text.length > 60) {
      return "The title must be 1 to 60 characters.";
    }
  }
  if (ruleId.startsWith("description.")) {
    const count = after.match(/<meta\b[^>]*name=["']description["']/gi)?.length ?? 0;
    if (count !== 1) {
      return "The page must have exactly one description.";
    }
  }
  if (ruleId === "structured-data.missing") {
    const raw = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i.exec(after)?.[1] ?? "";
    try {
      JSON.parse(raw);
    } catch {
      return "The structured data is not valid JSON.";
    }
  }
  if (!after.includes("<html") && before.includes("<html")) {
    return "The file no longer parses as a page.";
  }
  return null;
}

function scriptGrew(before: string, after: string, ruleId: string): boolean {
  const left = countScripts(before);
  const right = countScripts(after);
  if (ruleId === "structured-data.missing") {
    return right.all !== left.all + 1 || right.data !== left.data + 1;
  }
  return right.all !== left.all;
}
