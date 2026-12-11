export class ConfigError extends Error {
  readonly names: readonly string[];

  constructor(names: readonly string[]) {
    super(`Invalid environment: ${names.join(", ")}`);
    this.name = "ConfigError";
    this.names = names;
  }
}

export type TaskName = "fast" | "writer" | "research";

export type AppEnv = {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  mongoUri: string;
  sessionSecret: string;
  bffSecret: string;
  appOrigin: string;
  aiApiKey: string | null;
  aiBaseUrl: string;
  allowPaid: boolean;
  models: Record<TaskName, string | null>;
  timeouts: Record<TaskName, number | null>;
  maxTokens: Record<TaskName, number | null>;
  pageSpeedKey: string | null;
  pageSpeedDailyCap: number;
  allowLoopback: boolean;
  githubAppId: string | null;
  githubPrivateKey: string | null;
  facebookAppId: string | null;
  facebookAppSecret: string | null;
  instagramAppId: string | null;
  instagramAppSecret: string | null;
  imageModel: string | null;
};

const TASKS: readonly TaskName[] = ["fast", "writer", "research"];

export function loadEnv(env: NodeJS.ProcessEnv = process.env): AppEnv {
  const names: string[] = [];
  const nodeEnv = env.NODE_ENV === "production" || env.NODE_ENV === "test" ? env.NODE_ENV : "development";
  const mongoUri = readMongo(env.MONGODB_URI, names);
  const sessionSecret = readSecret(env.SESSION_SECRET, names);
  const bffSecret = readBff(env.BFF_SHARED_SECRET, names);
  const appOrigin = readOrigin(env.APP_ORIGIN, names);
  const host = readHost(env.HOST, names);
  const port = readPort(env.PORT, names);
  const allowPaid = readFlag(env.AI_ALLOW_PAID, "AI_ALLOW_PAID", names);
  const aiBaseUrl = readOptionalUrl(env.OPENAI_BASE_URL, "OPENAI_BASE_URL", names) ?? "https://api.openai.com/v1";
  const models = {} as Record<TaskName, string | null>;
  const timeouts = {} as Record<TaskName, number | null>;
  const maxTokens = {} as Record<TaskName, number | null>;
  for (const task of TASKS) {
    const modelName = `OPENAI_${task.toUpperCase()}_MODEL`;
    const timeoutName = `AI_${task.toUpperCase()}_TIMEOUT_MS`;
    const tokenName = `AI_${task.toUpperCase()}_MAX_TOKENS`;
    models[task] = readOptionalText(env[modelName], modelName, names);
    timeouts[task] = readOptionalInt(env[timeoutName], timeoutName, 1_000, 180_000, names);
    maxTokens[task] = readOptionalInt(env[tokenName], tokenName, 64, 8_000, names);
  }
  const pageSpeedDailyCap = readOptionalInt(env.PAGESPEED_DAILY_CAP, "PAGESPEED_DAILY_CAP", 0, 100_000, names) ?? 20;
  const githubAppId = readOptionalText(env.GITHUB_APP_ID, "GITHUB_APP_ID", names);
  const githubPrivateKey = readPrivateKey(env.GITHUB_APP_PRIVATE_KEY, names);
  const facebookAppId = readOptionalText(env.FACEBOOK_APP_ID, "FACEBOOK_APP_ID", names);
  const facebookAppSecret = readOptionalText(env.FACEBOOK_APP_SECRET, "FACEBOOK_APP_SECRET", names);
  const instagramAppId = readOptionalText(env.INSTAGRAM_APP_ID, "INSTAGRAM_APP_ID", names);
  const instagramAppSecret = readOptionalText(env.INSTAGRAM_APP_SECRET, "INSTAGRAM_APP_SECRET", names);
  const imageModel = readOptionalText(env.OPENAI_IMAGE_MODEL, "OPENAI_IMAGE_MODEL", names);
  if (names.length > 0 || mongoUri === null || sessionSecret === null || bffSecret === null || appOrigin === null || host === null || port === null) {
    throw new ConfigError(names);
  }
  return {
    nodeEnv,
    host,
    port,
    mongoUri,
    sessionSecret,
    bffSecret,
    appOrigin,
    aiApiKey: optionalKey(env.OPENAI_API_KEY),
    aiBaseUrl,
    allowPaid,
    models,
    timeouts,
    maxTokens,
    pageSpeedKey: optionalKey(env.PAGESPEED_API_KEY),
    pageSpeedDailyCap,
    allowLoopback: nodeEnv !== "production" && env.CRAWL_ALLOW_LOOPBACK === "true",
    githubAppId,
    githubPrivateKey,
    facebookAppId,
    facebookAppSecret,
    instagramAppId,
    instagramAppSecret,
    imageModel,
  };
}

function readPrivateKey(value: string | undefined, names: string[]): string | null {
  if (value === undefined || value.trim().length === 0) {
    return null;
  }
  const text = value.includes("\\n") ? value.replaceAll("\\n", "\n") : value;
  if (!text.includes("PRIVATE KEY") || text.length > 16_000) {
    names.push("GITHUB_APP_PRIVATE_KEY");
    return null;
  }
  return text;
}

function readMongo(value: string | undefined, names: string[]): string | null {
  const uri = value?.trim() ?? "";
  if (!uri.startsWith("mongodb://") && !uri.startsWith("mongodb+srv://")) {
    names.push("MONGODB_URI");
    return null;
  }
  return uri;
}

function readBff(value: string | undefined, names: string[]): string | null {
  const secret = value?.trim() ?? "";
  if (secret.length < 16) {
    names.push("BFF_SHARED_SECRET");
    return null;
  }
  return secret;
}

function readHost(value: string | undefined, names: string[]): string | null {
  const host = value?.trim() || "127.0.0.1";
  if (host.length > 255 || /[\s/]/.test(host)) {
    names.push("HOST");
    return null;
  }
  return host;
}

function readPort(value: string | undefined, names: string[]): number | null {
  const text = value?.trim() || "4000";
  if (!/^\d+$/.test(text)) {
    names.push("PORT");
    return null;
  }
  const port = Number(text);
  if (port < 1 || port > 65535) {
    names.push("PORT");
    return null;
  }
  return port;
}

function readSecret(value: string | undefined, names: string[]): string | null {
  const secret = value?.trim() ?? "";
  if (secret.length < 32) {
    names.push("SESSION_SECRET");
    return null;
  }
  return secret;
}

function readOrigin(value: string | undefined, names: string[]): string | null {
  let origin = value?.trim() ?? "";
  if ((origin.startsWith('"') && origin.endsWith('"')) || (origin.startsWith("'") && origin.endsWith("'"))) {
    origin = origin.slice(1, -1).trim();
  }
  try {
    const url = new URL(origin);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username.length > 0 || url.password.length > 0) {
      names.push("APP_ORIGIN");
      return null;
    }
    return url.origin;
  } catch {
    names.push("APP_ORIGIN");
    return null;
  }
}

function readFlag(value: string | undefined, name: string, names: string[]): boolean {
  const flag = value?.trim() ?? "";
  if (flag.length === 0 || flag === "false") {
    return false;
  }
  if (flag === "true") {
    return true;
  }
  names.push(name);
  return false;
}

function readOptionalText(value: string | undefined, name: string, names: string[]): string | null {
  const text = value?.trim() ?? "";
  if (text.length === 0) {
    return null;
  }
  if (text.length > 160 || /\s/.test(text)) {
    names.push(name);
    return null;
  }
  return text;
}

function readOptionalInt(value: string | undefined, name: string, min: number, max: number, names: string[]): number | null {
  const text = value?.trim() ?? "";
  if (text.length === 0) {
    return null;
  }
  if (!/^\d+$/.test(text)) {
    names.push(name);
    return null;
  }
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    names.push(name);
    return null;
  }
  return parsed;
}

function readOptionalUrl(value: string | undefined, name: string, names: string[]): string | null {
  const text = value?.trim() ?? "";
  if (text.length === 0) {
    return null;
  }
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.username.length > 0 || url.password.length > 0) {
      names.push(name);
      return null;
    }
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    names.push(name);
    return null;
  }
}

function optionalKey(value: string | undefined): string | null {
  const key = value?.trim() ?? "";
  return key.length === 0 ? null : key;
}
