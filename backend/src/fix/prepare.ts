import { lineDiff } from "./diff";
import { inventedClaim } from "./facts";
import { buildPatch, fixKind, type ProfileFacts } from "./fixers";
import { overCap, allowedRepoPath } from "./paths";
import { fileHash, type FixFile } from "./state";
import { validatePatch } from "./validate";
import type { SiteScan } from "../scan/map";
import { scanReady } from "../scan/map";

export type PageFile = { urlPath: string; filePath: string; blobSha: string; source: string; verified: boolean; value?: string; fresh?: boolean };

export function prepareFix(input: {
  ruleId: string;
  scan: SiteScan | null;
  now: Date;
  headSha: string;
  contentRoot: string;
  pages: PageFile[];
  profile: ProfileFacts;
  pageText: string;
  value?: string;
  confirmCanonical?: boolean;
  permissionsOk: boolean;
}): { ok: true; files: FixFile[]; warnings: string[] } | { ok: false; reason: string } {
  if (fixKind(input.ruleId) === "manual") {
    return { ok: false, reason: "This one cannot be changed from here." };
  }
  if (!input.permissionsOk) {
    return { ok: false, reason: "The GitHub installation needs Contents and Pull requests write permission." };
  }
  const stale = scanReady(input.scan, input.now, input.headSha);
  if (stale !== null) {
    return { ok: false, reason: stale };
  }
  if (input.pages.length === 0 || input.pages.some((page) => !page.verified)) {
    return { ok: false, reason: "The page-to-file mapping is not verified." };
  }
  const files: FixFile[] = [];
  const warnings: string[] = [];
  let diffLines = 0;
  for (const page of input.pages) {
    const pathError = allowedRepoPath(input.contentRoot, page.filePath);
    if (pathError !== null) {
      return { ok: false, reason: pathError };
    }
    const mapped = input.scan?.files.find((file) => file.filePath === page.filePath);
    const freshFile = page.fresh === true && page.blobSha.length === 0;
    if (!freshFile && (mapped === undefined || mapped.sha.length === 0 || mapped.sha !== page.blobSha)) {
      return { ok: false, reason: "A file changed since the scan. Run the scan again before writing." };
    }
    const value = page.value ?? input.value;
    if (value !== undefined && (input.ruleId.startsWith("title.") || input.ruleId.startsWith("description.") || input.ruleId === "content.thin" || input.ruleId === "image.alt-missing")) {
      const claim = inventedClaim(value, `${input.profile.businessName} ${input.profile.siteUrl} ${input.profile.allowedFacts.join(" ")} ${input.pageText} ${page.source}`);
      if (claim !== null) {
        return { ok: false, reason: claim };
      }
    }
    const patched = buildPatch(input.ruleId, {
      source: page.source,
      pageUrl: page.urlPath,
      siteUrl: input.profile.siteUrl,
      filePath: page.filePath,
      contentRoot: input.contentRoot,
      profile: input.profile,
      value,
      confirmCanonical: input.confirmCanonical,
    });
    if (!patched.ok) {
      return patched;
    }
    const invalid = validatePatch(page.source, patched.text, input.ruleId);
    if (invalid !== null) {
      return { ok: false, reason: invalid };
    }
    warnings.push(...patched.warnings);
    diffLines += lineDiff(page.source, patched.text).changed;
    files.push({
      path: page.filePath,
      blobSha: page.blobSha,
      beforeHash: fileHash(page.source),
      afterHash: fileHash(patched.text),
      before: page.source,
      after: patched.text,
    });
  }
  const cap = overCap(files.length, diffLines, Math.max(...files.map((file) => Math.max(Buffer.byteLength(file.before), Buffer.byteLength(file.after)))));
  if (cap !== null) {
    return { ok: false, reason: cap };
  }
  return { ok: true, files, warnings };
}
