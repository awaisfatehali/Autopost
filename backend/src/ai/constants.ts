import type { TaskName } from "../env";

export const DEFAULT_MODELS: Record<TaskName, string> = {
  fast: "baidu/ernie-5.5-flash-preview:free",
  writer: "baidu/ernie-5.5-flash-preview:free",
  research: "baidu/ernie-5.5-flash-preview:free",
};

export const DEFAULT_TIMEOUTS: Record<TaskName, number> = {
  fast: 90_000,
  writer: 90_000,
  research: 90_000,
};

export const DEFAULT_MAX_TOKENS: Record<TaskName, number> = {
  fast: 400,
  writer: 2_500,
  research: 1_200,
};

export const DEFAULT_TOKEN_BUDGET = 200_000;
export const DEFAULT_COST_BUDGET = 2;
export const DEFAULT_SCHEDULE = {
  day: "monday" as const,
  time: "08:00",
  timezone: "Asia/Karachi",
  enabled: false,
};
