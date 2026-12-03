import type { AppEnv, TaskName } from "../env";
import { DEFAULT_MAX_TOKENS, DEFAULT_MODELS, DEFAULT_TIMEOUTS } from "./constants";
import type { SettingsRecord } from "../settings/schema";

export function resolveTask(env: AppEnv, settings: SettingsRecord | null, task: TaskName): { model: string; timeoutMs: number; maxTokens: number; allowPaid: boolean } {
  const fallback = env.models[task] ?? DEFAULT_MODELS[task];
  const saved = settings?.models[task]?.trim() ?? "";
  return {
    model: pickModel(saved, fallback),
    timeoutMs: env.timeouts[task] ?? DEFAULT_TIMEOUTS[task],
    maxTokens: env.maxTokens[task] ?? DEFAULT_MAX_TOKENS[task],
    allowPaid: settings?.allowPaid ?? env.allowPaid,
  };
}

function pickModel(saved: string, fallback: string): string {
  if (saved.length === 0) {
    return fallback;
  }
  if (fallback.length === 0) {
    return saved;
  }
  if (legacyModel(saved) && !legacyModel(fallback)) {
    return fallback;
  }
  return saved;
}

function legacyModel(model: string): boolean {
  return model.startsWith("gemini-") || model.endsWith(":free") || model.includes("/");
}
