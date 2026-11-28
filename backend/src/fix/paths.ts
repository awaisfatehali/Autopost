const SAFE = /^[A-Za-z0-9._/-]+$/;
const BLOCKED = /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb)$/i;
const CONFIG = /\.(env|config\.(js|mjs|cjs|ts)|yml|yaml)$/i;

export const MAX_FILES = 25;
export const MAX_DIFF_LINES = 800;
export const MAX_FILE_BYTES = 100_000;

export function allowedRepoPath(contentRoot: string, filePath: string): string | null {
  const root = contentRoot.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  const path = filePath.replaceAll("\\", "/");
  if (path.length === 0 || path.startsWith("/") || path.includes("..") || path.includes("\0") || path.includes("//")) {
    return "That path is not inside the content root.";
  }
  if (!SAFE.test(path) || path.split("/").some((part) => part === "." || part === "..")) {
    return "That path has a character the app will not write.";
  }
  if (path === ".github" || path.startsWith(".github/") || BLOCKED.test(path) || CONFIG.test(path)) {
    return "That file is outside the files this app may change.";
  }
  const ext = path.slice(path.lastIndexOf("."));
  if (ext !== ".html" && ext !== ".xml" && ext !== ".txt") {
    return "This phase only changes .html, .xml, and .txt files.";
  }
  if (root.length > 0 && path !== root && !path.startsWith(`${root}/`)) {
    return "That file is outside the content root.";
  }
  return null;
}

export function overCap(files: number, diffLines: number, bytes: number): string | null {
  if (files > MAX_FILES) {
    return `This change touches ${files} files. The limit is ${MAX_FILES}.`;
  }
  if (diffLines > MAX_DIFF_LINES) {
    return `This change is ${diffLines} lines. The limit is ${MAX_DIFF_LINES}.`;
  }
  if (bytes > MAX_FILE_BYTES) {
    return "One of the files is larger than the size limit.";
  }
  return null;
}
