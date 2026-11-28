import { z } from "zod";

import type { TaskName } from "../env";
import { DEFAULT_COST_BUDGET, DEFAULT_SCHEDULE, DEFAULT_TOKEN_BUDGET } from "../ai/constants";

export const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const modelName = z.string().trim().min(1).max(160).refine((value) => !/\s/.test(value), "Enter one model id.");

export const settingsBody = z.object({
  models: z.object({ fast: modelName, writer: modelName, research: modelName }).strict(),
  allowPaid: z.boolean(),
  tokenBudget: z.number().int().min(1).max(5_000_000),
  costBudget: z.number().min(0).max(10_000),
  schedule: z.object({
    day: z.enum(weekdays),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:00."),
    timezone: z.string().trim().refine((value) => {
      try {
        Intl.DateTimeFormat("en-US", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Choose a known time zone."),
    enabled: z.boolean(),
  }).strict(),
  emailRecipients: z.array(z.string().trim().email().max(200)).max(10),
}).strict();

export type SettingsRecord = z.infer<typeof settingsBody>;

export function defaultSettings(models: Record<TaskName, string>, allowPaid: boolean): SettingsRecord {
  return {
    models,
    allowPaid,
    tokenBudget: DEFAULT_TOKEN_BUDGET,
    costBudget: DEFAULT_COST_BUDGET,
    schedule: { ...DEFAULT_SCHEDULE },
    emailRecipients: [],
  };
}

export function schedulerDecision(): { run: false; reason: "inactive_in_phase_0" } {
  return { run: false, reason: "inactive_in_phase_0" };
}
