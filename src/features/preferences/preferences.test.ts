import { describe, expect, it } from "vitest";
import { isValidPreferences } from "./validation";

describe("preference validation", () => {
  it("requires at least one known language", () => {
    expect(isValidPreferences({ languages: [], singers: [] })).toBe(false);
    expect(isValidPreferences({ languages: ["xx"], singers: [] })).toBe(false);
    expect(isValidPreferences({ languages: ["hi"], singers: [] })).toBe(true);
  });

  it("rejects duplicate and more than five singers", () => {
    const singers = Array.from({ length: 6 }, (_, index) => ({ id: `s${index}`, name: `Singer ${index}`, language: "hi" }));
    expect(isValidPreferences({ languages: ["hi"], singers })).toBe(false);
    expect(isValidPreferences({ languages: ["hi"], singers: [singers[0], singers[0]] })).toBe(false);
  });
});