export function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const source = fenced?.[1] ?? trimmed;
  const direct = readObject(source);
  if (direct !== null) {
    return direct;
  }
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  return readObject(source.slice(start, end + 1));
}

function readObject(source: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(source);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function modelAllowed(model: string, allowPaid: boolean): boolean {
  const name = model.trim();
  if (name.length === 0) {
    return false;
  }
  if (allowPaid || name.endsWith(":free")) {
    return true;
  }
  return !name.includes("/") && !name.startsWith("gemini-");
}
