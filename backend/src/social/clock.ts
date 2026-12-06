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

export function dueSlotKeys(times: readonly string[], timeZone: string, now: Date, taken: ReadonlySet<string>): string[] {
  const local = localDateTime(now, timeZone);
  if (local === null) {
    return [];
  }
  return times.filter((time) => local.time >= time && !taken.has(slotKey(local.date, time))).map((time) => slotKey(local.date, time));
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
