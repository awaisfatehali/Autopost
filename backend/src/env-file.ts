import { readFileSync } from "node:fs";
import path from "node:path";

export function loadEnvFile(file = path.resolve(process.cwd(), ".env")): void {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return;
  }
  const lines = text.split(/\r?\n/);
  let index = 0;
  while (index < lines.length) {
    const trimmed = lines[index].trim();
    index += 1;
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    const rawKey = trimmed.slice(0, eq).trim();
    const key = rawKey === "Gemini_API_KEY" ? "GEMINI_API_KEY" : rawKey;
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
      continue;
    }
    let value = trimmed.slice(eq + 1).trim();
    const quote = value.startsWith("\"") ? "\"" : value.startsWith("'") ? "'" : "";
    if (quote.length === 1 && !quoteClosed(value, quote)) {
      const parts = [value];
      while (index < lines.length) {
        const row = lines[index];
        index += 1;
        parts.push(row);
        if (quoteClosed(parts.join("\n"), quote)) {
          break;
        }
      }
      value = parts.join("\n");
    }
    if (process.env[key] !== undefined) {
      continue;
    }
    process.env[key] = unwrap(value);
  }
}

function quoteClosed(value: string, quote: string): boolean {
  if (!value.startsWith(quote) || value.length < 2 || !value.endsWith(quote)) {
    return false;
  }
  let slashes = 0;
  for (let i = value.length - 2; i >= 0 && value[i] === "\\"; i -= 1) {
    slashes += 1;
  }
  return slashes % 2 === 0;
}

function unwrap(value: string): string {
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}
