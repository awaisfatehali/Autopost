export class ConfigError extends Error {
  readonly names: readonly string[];

  constructor(names: readonly string[]) {
    super(`Invalid environment: ${names.join(", ")}`);
    this.name = "ConfigError";
    this.names = names;
  }
}

export type FrontendEnv = {
  backendUrl: string;
  bffSecret: string;
  secureCookie: boolean;
};

export function loadFrontendEnv(env: NodeJS.ProcessEnv = process.env): FrontendEnv {
  const names: string[] = [];
  const backendUrl = readUrl(env.BACKEND_URL, names);
  const secret = env.BFF_SHARED_SECRET?.trim() ?? "";
  if (secret.length < 16) {
    names.push("BFF_SHARED_SECRET");
  }
  if (names.length > 0 || backendUrl === null) {
    throw new ConfigError(names);
  }
  return { backendUrl, bffSecret: secret, secureCookie: env.NODE_ENV === "production" };
}

function readUrl(value: string | undefined, names: string[]): string | null {
  const text = value?.trim() ?? "";
  try {
    const url = new URL(text);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username.length > 0 || url.password.length > 0) {
      names.push("BACKEND_URL");
      return null;
    }
    if (url.hostname === "localhost") {
      url.hostname = "127.0.0.1";
    }
    return url.origin;
  } catch {
    names.push("BACKEND_URL");
    return null;
  }
}
