const SECRET_KEY = /password|secret|token|authorization|apikey|api_key|private|cookie|prompt|messages/i;

export function redact(value: unknown): unknown {
  return walk(value, 0);
}

function walk(value: unknown, depth: number): unknown {
  if (depth > 6) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => walk(item, depth + 1));
  }
  if (typeof value !== "object" || value === null) {
    return typeof value === "string" ? value.slice(0, 500) : value;
  }
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) {
      continue;
    }
    output[key] = walk(item, depth + 1);
  }
  return output;
}

export type AuditEntry = {
  action: string;
  actor: string;
  targetId: string | null;
  at: Date;
  details: unknown;
};

export function auditDocument(input: AuditEntry): AuditEntry {
  return { ...input, details: redact(input.details) };
}
