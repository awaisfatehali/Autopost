import { z } from "zod";

import type { TaskName } from "../env";
import { DEFAULT_COST_BUDGET, DEFAULT_SCHEDULE, DEFAULT_TOKEN_BUDGET } from "../ai/constants";
import { nextSocialDate, resolveBlogDate } from "../social/clock";

export const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const modelName = z.string().trim().min(1).max(160).refine((value) => !/\s/.test(value), "Enter one model id.");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:00.");
const zone = z.string().trim().refine((value) => {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "Choose a known time zone.");

const socialClock = z.object({
  enabled: z.boolean(),
  postsPerDay: z.number().int().min(1).max(4),
  times: z.array(clock).max(4),
  starts: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(4).default([]),
}).strict().superRefine((value, ctx) => {
  if (value.times.length !== value.postsPerDay) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Add one time for each post.", path: ["times"] });
  }
  if (new Set(value.times).size !== value.times.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Use a different minute for each post.", path: ["times"] });
  }
});

export const settingsBody = z.object({
  models: z.object({ fast: modelName, writer: modelName, research: modelName }).strict(),
  allowPaid: z.boolean(),
  tokenBudget: z.number().int().min(1).max(5_000_000),
  costBudget: z.number().min(0).max(10_000),
  schedule: z.object({
    day: z.enum(weekdays),
    time: clock,
    timezone: zone,
    enabled: z.boolean(),
  }).strict(),
  autopost: z.object({
    timezone: zone,
    blog: z.object({
      enabled: z.boolean(),
      day: z.enum(weekdays),
      time: clock,
      on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    }).strict(),
    social: socialClock,
  }).strict(),
  emailRecipients: z.array(z.string().trim().email().max(200)).max(10),
}).strict();

export type SettingsRecord = z.infer<typeof settingsBody>;

export function defaultAutopost(): SettingsRecord["autopost"] {
  return {
    timezone: DEFAULT_SCHEDULE.timezone,
    blog: { enabled: false, day: DEFAULT_SCHEDULE.day, time: DEFAULT_SCHEDULE.time, on: null },
    social: { enabled: false, postsPerDay: 1, times: ["12:00"], starts: [] },
  };
}

export function defaultSettings(models: Record<TaskName, string>, allowPaid: boolean): SettingsRecord {
  return {
    models,
    allowPaid,
    tokenBudget: DEFAULT_TOKEN_BUDGET,
    costBudget: DEFAULT_COST_BUDGET,
    schedule: { ...DEFAULT_SCHEDULE },
    autopost: defaultAutopost(),
    emailRecipients: [],
  };
}

export function withAutopost(value: SettingsRecord): SettingsRecord {
  const stored = value as SettingsRecord & { autopost?: SettingsRecord["autopost"] };
  const base = defaultAutopost();
  if (stored.autopost === undefined) {
    return { ...value, autopost: base };
  }
  const blog = stored.autopost.blog ?? base.blog;
  const social = { ...base.social, ...(stored.autopost.social ?? {}) };
  const savedStarts = Array.isArray(social.starts) ? social.starts : [];
  const starts = savedStarts.length === social.times.length ? savedStarts : [];
  return {
    ...value,
    autopost: {
      ...stored.autopost,
      blog: { ...base.blog, ...blog, on: blog.on ?? null },
      social: { ...social, starts },
    },
  };
}

export type BlogClock = { enabled: boolean; day: (typeof weekdays)[number]; time: string; on: string | null };

export function nextBlogDate(day: BlogClock["day"], time: string, timezone: string, now: Date): string | null {
  for (let offset = 0; offset <= 7; offset += 1) {
    const local = localClock(new Date(now.getTime() + offset * 24 * 60 * 60 * 1000), timezone);
    if (local === null || local.weekday !== day) {
      continue;
    }
    if (offset === 0 && local.time >= time) {
      continue;
    }
    return local.date;
  }
  return null;
}

export function scheduleBlog(settings: SettingsRecord, now: Date): SettingsRecord {
  const blog = settings.autopost.blog;
  if (!blog.enabled) {
    return { ...settings, autopost: { ...settings.autopost, blog: { ...blog, on: null } } };
  }
  const zone = settings.autopost.timezone;
  const picked = blog.on ?? nextBlogDate(blog.day, blog.time, zone, now);
  const on = picked === null ? null : resolveBlogDate(picked, blog.time, zone, now);
  const day = on === null ? blog.day : weekdayFromDate(on);
  return { ...settings, autopost: { ...settings.autopost, blog: { ...blog, day, on } } };
}

function weekdayFromDate(date: string): BlogClock["day"] {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
  return names[new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1)).getUTCDay()] ?? "monday";
}

export function scheduleSocial(settings: SettingsRecord, now: Date): SettingsRecord {
  const starts = settings.autopost.social.times.flatMap((time) => {
    const date = nextSocialDate(time, settings.autopost.timezone, now);
    return date === null ? [] : [date];
  });
  const social = starts.length === settings.autopost.social.times.length ? { ...settings.autopost.social, starts } : settings.autopost.social;
  return { ...settings, autopost: { ...settings.autopost, social } };
}

export function blogSlot(blog: BlogClock, timezone: string, now: Date): { due: true; slot: string } | { due: false } {
  if (!blog.enabled || blog.on === null) {
    return { due: false };
  }
  const local = localClock(now, timezone);
  if (local === null || local.date !== blog.on || local.time < blog.time) {
    return { due: false };
  }
  return { due: true, slot: blog.on };
}

function localClock(now: Date, timeZone: string): { weekday: string; time: string; date: string } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const bag = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
    if (bag.year === undefined || bag.month === undefined || bag.day === undefined || bag.weekday === undefined || bag.minute === undefined) {
      return null;
    }
    const hour = bag.hour === "24" ? "00" : (bag.hour ?? "").padStart(2, "0");
    return { weekday: bag.weekday.toLowerCase(), time: `${hour}:${bag.minute.padStart(2, "0")}`, date: `${bag.year}-${bag.month}-${bag.day}` };
  } catch {
    return null;
  }
}
