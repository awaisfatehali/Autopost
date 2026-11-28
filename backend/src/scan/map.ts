import { foldKey, pathOf } from "../../../seo/src/index";

export type MappedFile = { urlPath: string; filePath: string; sha: string; verified: boolean };

export type SiteScan = {
  targetId: string;
  status: "pending" | "confirmed";
  headSha: string;
  scannedAt: string;
  confirmedAt: string | null;
  files: MappedFile[];
};

const STALE_MS = 24 * 60 * 60 * 1000;

export function mapPages(input: { siteUrl: string; contentRoot: string; pageUrls: string[]; repoFiles: { path: string; sha: string }[]; repoName?: string }): MappedFile[] {
  const root = input.contentRoot.replace(/^\/+|\/+$/g, "");
  return input.pageUrls.map((url) => {
    const urlPath = pathOf(foldKey(url));
    const fileUrlPath = stripProjectPrefix(urlPath, input.siteUrl, input.repoName ?? "");
    const candidates = candidatesFor(fileUrlPath).map((relative) => (root.length === 0 ? relative : `${root}/${relative}`));
    const hits = input.repoFiles.filter((file) => candidates.includes(file.path));
    const hit = hits.length === 1 ? hits[0] : undefined;
    return {
      urlPath,
      filePath: hit?.path ?? candidates[0] ?? "",
      sha: hit?.sha ?? "",
      verified: hit !== undefined,
    };
  });
}

export function scanReady(scan: SiteScan | null, now: Date, headSha: string): string | null {
  if (scan === null || scan.status !== "confirmed" || scan.confirmedAt === null) {
    return "Run and confirm the repo scan first.";
  }
  if (scan.headSha !== headSha || now.getTime() - Date.parse(scan.confirmedAt) > STALE_MS) {
    return "The repo scan is out of date. Run it again and confirm it.";
  }
  return null;
}

function candidatesFor(urlPath: string): string[] {
  const path = urlPath.split("?")[0] ?? "/";
  if (path === "/" || path.length === 0) {
    return ["index.html"];
  }
  const bare = path.replace(/^\/+/, "").replace(/\/+$/, "");
  if (bare.toLowerCase().endsWith(".html")) {
    return [bare];
  }
  return [`${bare}.html`, `${bare}/index.html`];
}

function stripProjectPrefix(urlPath: string, siteUrl: string, repoName: string): string {
  if (repoName.length === 0 || !urlPath.startsWith("/")) {
    return urlPath;
  }
  let host = "";
  try {
    host = new URL(siteUrl).host.toLowerCase();
  } catch {
    return urlPath;
  }
  if (!host.endsWith(".github.io")) {
    return urlPath;
  }
  const segment = urlPath.split("/")[1] ?? "";
  if (segment.toLowerCase() !== repoName.toLowerCase()) {
    return urlPath;
  }
  const rest = urlPath.slice(segment.length + 1);
  return rest.length === 0 ? "/" : rest;
}
