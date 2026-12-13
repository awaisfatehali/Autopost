export function localDateTime(now: Date, timeZone: string): { date: string; time: string; weekday: string } | null {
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
    return { date: `${bag.year}-${bag.month}-${bag.day}`, time: `${hour}:${bag.minute.padStart(2, "0")}`, weekday: bag.weekday.toLowerCase() };
  } catch {
    return null;
  }
}

export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return date;
  }
  const next = new Date(Date.UTC(year, month - 1, day + days));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function resolveBlogDate(date: string, time: string, timeZone: string, now: Date): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }
  const instant = zonedInstant(date, time, timeZone);
  if (instant === null) {
    return null;
  }
  if (instant.getTime() > now.getTime()) {
    return date;
  }
  const local = localDateTime(now, timeZone);
  if (local === null) {
    return null;
  }
  return local.time < time ? local.date : shiftDate(local.date, 1);
}

export function nextSocialDate(time: string, timeZone: string, now: Date): string | null {
  const local = localDateTime(now, timeZone);
  if (local === null) {
    return null;
  }
  return local.time < time ? local.date : shiftDate(local.date, 1);
}

export function nextWeekday(day: string, time: string, timeZone: string, now: Date): string | null {
  for (let offset = 0; offset <= 7; offset += 1) {
    const local = localDateTime(new Date(now.getTime() + offset * 24 * 60 * 60 * 1000), timeZone);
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

export function zonedInstant(date: string, time: string, timeZone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }
  let guess = new Date(`${date}T${time}:00Z`);
  if (Number.isNaN(guess.getTime())) {
    return null;
  }
  for (let pass = 0; pass < 3; pass += 1) {
    const local = localDateTime(guess, timeZone);
    if (local === null) {
      return null;
    }
    const delta = Date.parse(`${date}T${time}:00Z`) - Date.parse(`${local.date}T${local.time}:00Z`);
    if (delta === 0) {
      return guess;
    }
    guess = new Date(guess.getTime() + delta);
  }
  const local = localDateTime(guess, timeZone);
  return local !== null && local.date === date && local.time === time ? guess : null;
}

export function formatClock(time: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  const hourText = match?.[1];
  const minute = match?.[2];
  if (hourText === undefined || minute === undefined) {
    return time;
  }
  const hour24 = Number(hourText);
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour}:${minute} ${hour24 >= 12 ? "PM" : "AM"}`;
}

export function blogWait(picked: string | null, time: string, timeZone: string, now: Date): string {
  const date = picked !== null && /^\d{4}-\d{2}-\d{2}$/.test(picked) ? resolveBlogDate(picked, time, timeZone, now) : null;
  return waitCopy({ label: "The next blog", date, time, timeZone, now, due: "Writing it now." });
}

export function socialWaits(times: readonly string[], starts: readonly string[], timeZone: string, now: Date, useStored: boolean, taken: ReadonlySet<string> = new Set()): string[] {
  return times.map((time, index) => {
    const stored = useStored && starts.length === times.length ? starts[index] ?? null : nextSocialDate(time, timeZone, now);
    const date = stored !== null && taken.has(`${stored}T${time}`) ? nextSocialDate(time, timeZone, now) : stored;
    const label = times.length === 1 ? "The next social post" : `Post ${index + 1}`;
    return waitCopy({ label, date, time, timeZone, now, due: "Publishing it now." });
  });
}

export function waitCopy(input: { label: string; date: string | null; time: string; timeZone: string; now: Date; due: string }): string {
  if (input.date === null) {
    return "Save to set the next post.";
  }
  const instant = zonedInstant(input.date, input.time, input.timeZone);
  const clock = formatClock(input.time);
  if (instant === null || instant.getTime() <= input.now.getTime()) {
    return `${input.label} is due at ${clock}. ${input.due}`;
  }
  const today = localDateTime(input.now, input.timeZone)?.date ?? "";
  const when = input.date === today ? "today" : today.length > 0 && shiftDate(today, 1) === input.date ? "tomorrow" : calendarDate(input.date);
  return `${input.label} starts ${when} at ${clock}. ${remaining(instant, input.now)} left.`;
}

function remaining(target: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((target.getTime() - now.getTime()) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) {
    parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  }
  if (hours > 0) {
    parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  }
  if (mins > 0 || parts.length === 0) {
    parts.push(`${mins} ${mins === 1 ? "minute" : "minutes"}`);
  }
  return parts.join(" ");
}

function calendarDate(date: string): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1)));
}
