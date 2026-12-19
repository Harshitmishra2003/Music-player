import { afterEach, describe, expect, it, vi } from "vitest";
import { mixDay, mixWeekStart, nextMixBoundary } from "./mixDay";

afterEach(() => vi.useRealTimers());

describe("mix day boundaries", () => {
  it("keeps 4:29 AM in the previous mix day and rolls at 4:30 AM", () => {
    expect(mixDay(new Date(2026, 11, 18, 4, 29))).toBe("2026-12-17");
    expect(mixDay(new Date(2026, 11, 18, 4, 30))).toBe("2026-12-18");
    expect(new Date(nextMixBoundary(new Date(2026, 11, 18, 4, 29))).getHours()).toBe(4);
    expect(new Date(nextMixBoundary(new Date(2026, 11, 18, 4, 29))).getMinutes()).toBe(30);
  });

  it("calculates boundaries using local calendar dates across DST changes", () => {
    const before = new Date(2026, 2, 8, 4, 29);
    expect(mixDay(before)).toBe("2026-03-07");
    expect(new Date(nextMixBoundary(before)).getDate()).toBe(8);
    expect(mixDay(new Date(2026, 2, 8, 4, 30))).toBe("2026-03-08");
  });

  it("starts the week on Monday at the 4:30 AM boundary", () => {
    expect(mixWeekStart(new Date(2026, 11, 21, 4, 29))).toBe("2026-12-14");
    expect(mixWeekStart(new Date(2026, 11, 21, 4, 30))).toBe("2026-12-21");
  });

  it("crosses the mix-day boundary with fake timers", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 4, 29));
    expect(mixDay()).toBe("2026-12-17");
    vi.advanceTimersByTime(60_000);
    expect(mixDay()).toBe("2026-12-18");
  });
});
