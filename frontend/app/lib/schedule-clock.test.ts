import { describe, expect, it } from "vitest";

import { blogWait, nextSocialDate, nextWeekday, resolveBlogDate, waitCopy } from "./schedule-clock";

const zone = "Asia/Karachi";

describe("schedule start", () => {
  it("starts a social time today when it is still ahead and tomorrow when it has passed", () => {
    expect(nextSocialDate("14:48", zone, new Date("2026-12-13T09:43:00.000Z"))).toBe("2026-12-13");
    expect(nextSocialDate("14:48", zone, new Date("2026-12-13T17:18:00.000Z"))).toBe("2026-12-14");
  });

  it("keeps a future calendar date and moves a passed time to the next day", () => {
    const now = new Date("2026-12-13T17:18:00.000Z");
    expect(resolveBlogDate("2026-12-20", "14:15", zone, now)).toBe("2026-12-20");
    expect(resolveBlogDate("2026-12-13", "14:15", zone, now)).toBe("2026-12-14");
    expect(blogWait("2026-12-20", "14:15", zone, now)).toContain("Sunday, 20 December 2026");
    expect(blogWait("2026-12-20", "14:15", zone, now)).toContain("left");
  });

  it("keeps the nearest blog weekday and moves to the following week after that time", () => {
    expect(nextWeekday("thursday", "18:00", zone, new Date("2026-12-03T10:00:00.000Z"))).toBe("2026-12-03");
    expect(nextWeekday("thursday", "16:00", zone, new Date("2026-12-03T11:10:00.000Z"))).toBe("2026-12-10");
  });

  it("states the time left until the next start", () => {
    const copy = waitCopy({
      label: "Post 1",
      date: "2026-12-14",
      time: "14:48",
      timeZone: zone,
      now: new Date("2026-12-13T17:18:00.000Z"),
      due: "The next worker wake publishes it.",
    });
    expect(copy).toBe("Post 1 starts tomorrow at 2:48 PM. 16 hours 30 minutes left.");
  });
});
