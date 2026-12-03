export type UsageNumbers = {
  promptTokens: number | null;
  completionTokens: number | null;
  cost: number | null;
  costState: "known" | "unknown";
  tokenState: "known" | "unknown";
};

export function readUsage(body: unknown): UsageNumbers {
  const meta = record(record(body)?.usageMetadata);
  const usage = meta ?? (record(body) && record(record(body)?.usage) ? record(record(body)?.usage) : null);
  const prompt = numberOrNull(usage?.promptTokenCount ?? usage?.prompt_tokens ?? usage?.input_tokens);
  const completion = numberOrNull(usage?.candidatesTokenCount ?? usage?.completion_tokens ?? usage?.output_tokens);
  const cost = numberOrNull(usage?.cost);
  return {
    promptTokens: prompt,
    completionTokens: completion,
    cost,
    costState: cost === null ? "unknown" : "known",
    tokenState: prompt === null || completion === null ? "unknown" : "known",
  };
}

export type BudgetState = {
  usedTokens: number;
  usedCost: number;
  tokenLimit: number;
  costLimit: number;
};

export function budgetStop(state: BudgetState): "allow" | "token_budget" | "cost_budget" {
  if (state.usedTokens >= state.tokenLimit) {
    return "token_budget";
  }
  if (state.usedCost >= state.costLimit) {
    return "cost_budget";
  }
  return "allow";
}

export function addKnownUsage(state: BudgetState, usage: UsageNumbers): BudgetState {
  const tokens = usage.tokenState === "known" ? (usage.promptTokens ?? 0) + (usage.completionTokens ?? 0) : 0;
  const cost = usage.costState === "known" ? usage.cost ?? 0 : 0;
  return { ...state, usedTokens: state.usedTokens + tokens, usedCost: state.usedCost + cost };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
