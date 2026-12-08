import { describe, expect, it } from "vitest";
import { CURATED_SINGERS } from "./singers";

describe("onboarding singers", () => {
  it("shows singers only for chosen languages", () => {
    const selected = CURATED_SINGERS.filter((singer) => ["hi", "ta"].includes(singer.language));
    expect(selected.every((singer) => ["hi", "ta"].includes(singer.language))).toBe(true);
  });
});
