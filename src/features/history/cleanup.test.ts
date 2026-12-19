import { describe, expect, it } from "vitest";
import { getCleanupPlan } from "./cleanup";

describe("retention cleanup", () => {
  it("keeps seven mix days and five mix weeks while deleting older data", () => {
    const today = "2026-12-18";
    const currentWeek = "2026-12-14";
    expect(getCleanupPlan({
      history: [
        { id: "old", playedAt: new Date(2026, 11, 1).getTime() },
        { id: "missing-expiry", day: "2026-12-01" },
        { id: "recent", playedAt: new Date(2026, 11, 17).getTime() },
      ],
      dailyMixes: ["2026-12-11", "2026-12-12", "2026-12-16", "2026-12-17", "2026-12-18"],
      weeklyMixes: ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", currentWeek],
      stats: ["2026-12-11", "2026-12-12", "2026-12-18"],
    }, today, new Date(2026, 11, 18, 12).getTime())).toEqual({
      history: ["old", "missing-expiry"],
      dailyMixes: ["2026-12-11"],
      weeklyMixes: ["2026-11-09"],
      stats: ["2026-12-11"],
    });
  });
});
