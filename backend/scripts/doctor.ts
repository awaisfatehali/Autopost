import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SKIP = new Set(["node_modules", ".next", "dist", "coverage", ".git"]);
const CODE = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);

export function fixedPasswordAdmin(source: string): boolean {
  if (!source.includes("hashPassword") || !/collection\(\s*["']admins["']\s*\)/.test(source)) {
    return false;
  }
  if (/hashPassword\(\s*["'`][^"'`]+["'`]\s*\)/.test(source)) {
    return true;
  }
  const literals = new Set<string>();
  for (const match of source.matchAll(/(?:const|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*["'`][^"'`]+["'`]/g)) {
    const name = match[1];
    if (name !== undefined) {
      literals.add(name);
    }
  }
  for (const match of source.matchAll(/hashPassword\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g)) {
    const name = match[1];
    if (name !== undefined && literals.has(name)) {
      return true;
    }
  }
  return false;
}

export function findFixedPasswordAdmins(root: string): string[] {
  const found: string[] = [];
  walk(root, root, found);
  return found;
}

function walk(root: string, directory: string, found: string[]): void {
  for (const name of readdirSync(directory)) {
    if (SKIP.has(name)) {
      continue;
    }
    const full = path.join(directory, name);
    const info = statSync(full);
    if (info.isDirectory()) {
      walk(root, full, found);
      continue;
    }
    if (name === "package.json") {
      if (seedScript(readFileSync(full, "utf8"))) {
        found.push(path.relative(root, full));
      }
      continue;
    }
    if (!CODE.has(path.extname(name)) || !fixedPasswordAdmin(readFileSync(full, "utf8"))) {
      continue;
    }
    found.push(path.relative(root, full));
  }
}

function seedScript(source: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null || !("scripts" in parsed)) {
    return false;
  }
  const scripts = parsed.scripts;
  if (typeof scripts !== "object" || scripts === null) {
    return false;
  }
  return Object.values(scripts).some((value) => typeof value === "string" && /(?:^|[\s/])seed\.ts\b/.test(value));
}

function main(): void {
  const root = path.resolve(__dirname, "../..");
  const found = findFixedPasswordAdmins(root);
  if (found.length === 0) {
    process.stdout.write("PASS no file creates an admin with a fixed password.\n");
    return;
  }
  for (const file of found) {
    process.stdout.write(`FAIL ${file.replaceAll("\\", "/")} creates an admin with a fixed password.\n`);
  }
  process.exit(1);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main();
}
