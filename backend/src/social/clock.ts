export function localDateTime(now: Date, timeZone: string): { date: string; time: string } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const bag = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
    if (bag.year === undefined || bag.month === undefined || bag.day === undefined || bag.minute === undefined) {
      return null;
    }
    const hour = bag.hour === "24" ? "00" : (bag.hour ?? "").padStart(2, "0");
    return { date: `${bag.year}-${bag.month}-${bag.day}`, time: `${hour}:${bag.minute.padStart(2, "0")}` };
  } catch {
    return null;
  }
}

export function slotKey(date: string, time: string): string {
  return `${date}T${time}`;
}

export function dueSlotKeys(times: readonly string[], timeZone: string, now: Date, taken: ReadonlySet<string>, starts?: readonly string[]): string[] {
  const local = localDateTime(now, timeZone);
  if (local === null) {
    return [];
  }
  return times.flatMap((time, index) => {
    const start = starts?.[index];
    if (start !== undefined && local.date < start) {
      return [];
    }
    if (local.time < time || taken.has(slotKey(local.date, time))) {
      return [];
    }
    return [slotKey(local.date, time)];
  });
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

export function sameLocalDate(instant: Date, now: Date, timeZone: string): boolean {
  const left = localDateTime(instant, timeZone);
  const right = localDateTime(now, timeZone);
  return left !== null && right !== null && left.date === right.date;
}
