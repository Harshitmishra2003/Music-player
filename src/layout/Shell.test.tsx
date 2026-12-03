import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import Shell from "./Shell";

const layout = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/shared/hooks", () => ({ useIsDesktop: () => layout.desktop, fmt: () => "0:00" }));
vi.mock("@/features/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/features/library", () => ({
  useLibrary: () => ({ playlists: [], liked: null, isLiked: () => false, toggleLike: vi.fn() }),
}));
vi.mock("@/features/player", () => ({
  usePlayer: () => ({
    current: { id: "yt:one", title: "Test song", artist: "Artist", source: "youtube", videoId: "one" },
    source: { id: "playlist:one", name: "Private playlist name" },
    queue: [], index: 0, playing: false, buffering: false, time: 0, duration: 0, volume: 0.8,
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
});
