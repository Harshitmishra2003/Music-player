import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import Shell, { UpNext } from "./Shell";

const layout = vi.hoisted(() => ({ desktop: true }));
const queueState = vi.hoisted(() => ({
  queue: [
    { id: "yt:one", title: "Playing", artist: "Artist", source: "youtube", videoId: "one" },
    { id: "yt:two", title: "Next song", artist: "Artist", source: "youtube", videoId: "two" },
    { id: "yt:three", title: "Later song", artist: "Artist", source: "youtube", videoId: "three" },
  ],
}));
vi.mock("@/shared/hooks", () => ({ useIsDesktop: () => layout.desktop, fmt: () => "0:00" }));
vi.mock("@/features/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/features/history", () => ({ useListening: () => ({ recordSearch: vi.fn() }) }));
vi.mock("@/features/library", () => ({
  useLibrary: () => ({ playlists: [], liked: null, isLiked: () => false, toggleLike: vi.fn() }),
}));
vi.mock("@/features/player", () => ({
  usePlayer: () => ({
    current: { id: "yt:one", title: "Test song", artist: "Artist", source: "youtube", videoId: "one" },
    source: { id: "playlist:one", name: "Private playlist name" },
    queue: queueState.queue, index: 0, playing: false, buffering: false, time: 0, duration: 0, volume: 0.8,
    shuffle: false, repeat: "off",
  }),
}));

describe("player source display", () => {
  it.each([true, false])("hides playback origin in the %s desktop layout", (desktop) => {
    layout.desktop = desktop;
    const markup = renderToStaticMarkup(<MemoryRouter><Shell><p>Content</p></Shell></MemoryRouter>);
    expect(markup).toContain("Test song");
    expect(markup).not.toContain("Private playlist name");
    expect(markup.toLowerCase()).not.toContain("playing from");
    expect(markup).not.toContain("This device");
  });

  it.each([true, false])("offers an expand button in the %s desktop layout", (desktop) => {
    layout.desktop = desktop;
    const markup = renderToStaticMarkup(<MemoryRouter><Shell><p>Content</p></Shell></MemoryRouter>);
    expect(markup).toContain('aria-label="Expand player"');
    expect(markup).toContain('aria-controls="full-player"');
    expect(markup).toContain('id="full-player"');
    expect(markup).toContain('aria-label="Minimise player"');
  });

  it("uses a CD display on desktop without duplicating playback controls", () => {
    layout.desktop = true;
    const markup = renderToStaticMarkup(<MemoryRouter><Shell><p>Content</p></Shell></MemoryRouter>);
    expect(markup).toContain('class="cd-disc"');
    expect(markup).toContain("cd-art");
    expect(markup).toContain('class="desktop-full-backdrop"');
    expect(markup).toContain('aria-label="Enter full screen"');
    expect(markup.match(/aria-label="Play"/g)).toHaveLength(1);
    expect(markup.match(/aria-label="Seek"/g)).toHaveLength(1);
  });

  describe("up next", () => {
    it("initially shows one song and a view-more button", () => {
      const markup = renderToStaticMarkup(<UpNext />);
      expect(markup).toContain("Next song");
      expect(markup).not.toContain("Later song");
      expect(markup).toContain("2 in queue");
      expect(markup).toContain("View more");
      expect(markup).toContain('aria-expanded="false"');
    });
  });
});
