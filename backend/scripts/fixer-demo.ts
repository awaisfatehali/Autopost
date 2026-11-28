import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { lineDiff } from "../src/fix/diff";
import { fixKind, buildPatch, type ProfileFacts } from "../src/fix/fixers";
import { validatePatch } from "../src/fix/validate";
import { RULES } from "../../seo/src/registry";

const profile: ProfileFacts = { businessName: "Bucks Home Value", siteUrl: "https://example.com", allowedFacts: ["The office is in Bucks County."] };
const root = path.resolve("test/fixtures/site");
const home = readFileSync(path.join(root, "index.html"), "utf8");
const about = readFileSync(path.join(root, "about/index.html"), "utf8");
const share = readFileSync(path.join(root, "share.html"), "utf8");

const alias = home.replace("<head>", "<head>\r\n  <link rel=\"canonical\" href=\"https://example.com/index.html\">");
const titled = about.replace("<title>Home</title>", "<title>About Bucks Home Value</title>");
const described = home.replace("<head>", "<head>\r\n  <meta name=\"description\" content=\"Bucks Home Value helps home owners.\">");
const cases: { ruleId: string; source: string; filePath: string; value?: string; confirm?: boolean }[] = [
  { ruleId: "title.missing", source: home.replace(/\s*<title>Home<\/title>/, ""), filePath: "index.html", value: "Bucks Home Value" },
  { ruleId: "title.empty", source: home.replace("<title>Home</title>", "<title></title>"), filePath: "index.html", value: "Bucks Home Value" },
  { ruleId: "title.duplicate", source: about, filePath: "about/index.html", value: "About Bucks Home Value" },
  { ruleId: "title.too-long", source: home.replace("<title>Home</title>", `<title>${"Home ".repeat(20).trim()}</title>`), filePath: "index.html", value: "Bucks Home Value" },
  { ruleId: "title.too-short", source: home.replace("<title>Home</title>", "<title>Hi</title>"), filePath: "index.html", value: "Bucks Home Value" },
  { ruleId: "description.missing", source: home, filePath: "index.html", value: "Bucks Home Value helps home owners." },
  { ruleId: "description.empty", source: described.replace("Bucks Home Value helps home owners.", ""), filePath: "index.html", value: "Bucks Home Value helps home owners." },
  { ruleId: "description.duplicate", source: described, filePath: "index.html", value: "Notes from Bucks Home Value." },
  { ruleId: "description.too-long", source: described.replace("Bucks Home Value helps home owners.", "Bucks Home Value ".repeat(12).trim()), filePath: "index.html", value: "Bucks Home Value helps home owners." },
  { ruleId: "description.too-short", source: described.replace("Bucks Home Value helps home owners.", "Hi"), filePath: "index.html", value: "Bucks Home Value helps home owners." },
  { ruleId: "image.alt-missing", source: home, filePath: "index.html", value: "Front of a house" },
  { ruleId: "og.missing", source: share, filePath: "share.html" },
  { ruleId: "twitter.missing", source: share, filePath: "share.html" },
  { ruleId: "canonical.missing", source: home, filePath: "index.html" },
  { ruleId: "canonical.elsewhere", source: alias, filePath: "index.html", confirm: true },
  { ruleId: "viewport.missing", source: home, filePath: "index.html" },
  { ruleId: "language.missing", source: home, filePath: "index.html" },
  { ruleId: "structured-data.missing", source: titled, filePath: "about/index.html" },
];

const lines: string[] = ["# Fixer demo", "", `Offline fixture: \`backend/test/fixtures/site\`. No network and no secrets. index.html line endings: ${home.includes("\r\n") ? "CRLF" : "LF"}.`, ""];
lines.push("## Fixers", "");
lines.push("| Rule | Kind |");
lines.push("| --- | --- |");
for (const rule of RULES) {
  const kind = fixKind(rule.id);
  lines.push(`| ${rule.id} | ${kind === "text" || kind === "model" ? "text (AI-assisted)" : kind} |`);
}
lines.push("", "## Rules with no fixer in this phase", "");
lines.push("| Rule | Reason |");
lines.push("| --- | --- |");
for (const rule of RULES) {
  if (fixKind(rule.id) !== "manual") {
    continue;
  }
  lines.push(`| ${rule.id} | Fix manually. ${rule.how} |`);
}
lines.push("", "## Before and after", "");
for (const item of cases) {
  const patched = buildPatch(item.ruleId, {
    source: item.source,
    pageUrl: "https://example.com/",
    siteUrl: profile.siteUrl,
    filePath: item.filePath,
    contentRoot: "",
    profile,
    value: item.value,
    confirmCanonical: item.confirm,
  });
  lines.push(`### ${item.ruleId}`, "");
  if (!patched.ok) {
    lines.push(`Validation: failed. ${patched.reason}`, "");
    continue;
  }
  const reason = validatePatch(item.source, patched.text, item.ruleId);
  const diff = lineDiff(item.source, patched.text).lines.filter((line) => line.kind !== "ctx" && line.kind !== "skip");
  lines.push("```diff");
  lines.push(`--- ${item.filePath}`);
  lines.push(`+++ ${item.filePath}`);
  for (const line of diff) {
    lines.push(`${line.kind === "add" ? "+" : "-"}${line.text}`);
  }
  lines.push("```", "");
  lines.push(`Validation: ${reason === null ? "passed" : `failed. ${reason}`}`);
  lines.push(patched.warnings.length > 0 ? `Warnings: ${patched.warnings.join(" ")}` : "Warnings: none", "");
}

writeFileSync(path.resolve("../docs/fixer-demo.md"), `${lines.join("\n")}\n`);
process.stdout.write("Wrote docs/fixer-demo.md\n");
