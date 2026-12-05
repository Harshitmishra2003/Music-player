import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AccountView } from "./views";

vi.mock("@/features/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/features/library", () => ({ useLibrary: () => ({ lists: [] }) }));
vi.mock("@/features/player", () => ({
  STREAM_QUALITIES: ["auto", "low", "medium", "high"],
  usePlayer: () => ({
    current: null, audioPreset: "flat", balance: 0, playbackSpeed: 1,
    enhancementEnabled: true, autoplay: true, streamQuality: "high",
  }),
}));

describe("streaming quality settings", () => {
  it("disables all quality choices while showing the saved preference", () => {
    const markup = renderToStaticMarkup(<MemoryRouter><AccountView /></MemoryRouter>);
    const qualitySection = markup.split('id="stream-quality-heading"')[1].split("</section>")[0];
    expect(qualitySection).toContain("temporarily unavailable");
    expect(qualitySection.match(/role="radio"[^>]*disabled=""/g)).toHaveLength(4);
    expect(qualitySection).toMatch(/aria-checked="true"[^>]*disabled=""[^>]*><b>High<\/b>/);
  });
});
