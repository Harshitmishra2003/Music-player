import { describe, expect, it } from "vitest";
import { isValidPreferences } from "./validation";
import { shouldRedirectToOnboarding } from "./onboardingRouting";

describe("preference validation", () => {
  it("requires at least one known language", () => {
    expect(isValidPreferences({ languages: [], singers: [] })).toBe(false);
    expect(isValidPreferences({ languages: ["xx"], singers: [] })).toBe(false);
    expect(isValidPreferences({ languages: ["hi"], singers: [] })).toBe(true);
  });

  describe("onboarding routing safety", () => {
    const route = {
      hasUser: true, loaded: true, synced: true, error: "",
      onboardingDone: false, pathname: "/home",
    };

    it("does not redirect while preferences are unconfirmed, unavailable, or loading", () => {
      expect(shouldRedirectToOnboarding({ ...route, loaded: false, synced: false })).toBe(false);
      expect(shouldRedirectToOnboarding({ ...route, synced: false })).toBe(false);
      expect(shouldRedirectToOnboarding({ ...route, error: "offline" })).toBe(false);
    });

    it("redirects only after the server confirms onboarding is incomplete", () => {
      expect(shouldRedirectToOnboarding(route)).toBe(true);
      expect(shouldRedirectToOnboarding({ ...route, onboardingDone: true })).toBe(false);
      expect(shouldRedirectToOnboarding({ ...route, pathname: "/onboarding/singers" })).toBe(false);
    });
  });

  it("rejects duplicate and more than five singers", () => {
    const singers = Array.from({ length: 6 }, (_, index) => ({ id: `s${index}`, name: `Singer ${index}`, language: "hi" }));
    expect(isValidPreferences({ languages: ["hi"], singers })).toBe(false);
    expect(isValidPreferences({ languages: ["hi"], singers: [singers[0], singers[0]] })).toBe(false);
  });
});