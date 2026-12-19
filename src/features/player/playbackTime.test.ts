import { describe, expect, it } from "vitest";
import { restoredPlaybackTime } from "./playbackTime";

describe("restored playback position", () => {
  it("restores a saved position unless the track is already at its end", () => {
    expect(restoredPlaybackTime(45, 180)).toBe(45);
    expect(restoredPlaybackTime(175, 180)).toBe(0);
    expect(restoredPlaybackTime(200, 180)).toBe(0);
  });

  it("resets invalid or non-positive positions", () => {
    expect(restoredPlaybackTime(0, 180)).toBe(0);
    expect(restoredPlaybackTime(-1, 180)).toBe(0);
    expect(restoredPlaybackTime(Number.NaN, 180)).toBe(0);
  });
});
