import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { RecommendedPlaylist } from "./RecommendedPlaylist";
import { HistoryList, RecommendedPlaylistView } from "./views";

vi.mock("@/features/library", () => ({
  useLibrary: () => ({ savePlaylist: vi.fn(), isLiked: () => false, toggleLike: vi.fn() }),
}));
vi.mock("@/features/player", () => ({
  usePlayer: () => ({
    current: null, playing: false, source: { id: "", name: "" }, playQueue: vi.fn(), toggle: vi.fn(),
  }),
  STREAM_QUALITIES: ["auto", "low", "medium", "high"],
}));

describe("recommended playlist page", () => {
  it("opens a recommendation separately from its play and save controls", () => {
    const songs = [{ id: "yt:one", source: "youtube" as const, videoId: "one", title: "Test song", artist: "Artist", duration: 180 }];
    const markup = renderToStaticMarkup(
      <MemoryRouter><RecommendedPlaylist id="picks:today:0" name="Daily picks" songs={songs} /></MemoryRouter>,
    );
    expect(markup).toContain('href="/recommended-playlist"');
    expect(markup).toContain('aria-label="Play Daily picks"');
    expect(markup).toContain('aria-label="Add Daily picks to your playlists"');
    expect(markup).not.toContain("View songs");
  });

  describe("listening history", () => {
    const songs = Array.from({ length: 7 }, (_, index) => ({
      id: `yt:${index}`, source: "youtube" as const, videoId: String(index),
      title: `Song ${index + 1}`, artist: "Artist", duration: 180,
    }));

    it("initially shows five songs in a scrollable region with a view-more button", () => {
      const markup = renderToStaticMarkup(<HistoryList day="2026-12-03" songs={songs} />);
      expect(markup).toContain('class="history-scroll"');
      expect(markup).toContain('aria-label="Listening history"');
      expect(markup).toContain("Song 5");
      expect(markup).not.toContain("Song 6");
      expect(markup).toContain("View more");
    });

    it("does not offer view more when all songs are shown", () => {
      const markup = renderToStaticMarkup(<HistoryList day="2026-12-03" songs={songs.slice(0, 5)} />);
      expect(markup).not.toContain("View more");
    });
  });

  it("shows a playlist with play-all, save and its songs", () => {
    const state = {
      id: "picks:today:0", name: "Daily picks",
      songs: [{ id: "yt:one", source: "youtube", videoId: "one", title: "Test song", artist: "Artist", duration: 180 }],
    };
    const markup = renderToStaticMarkup(
      <MemoryRouter initialEntries={[{ pathname: "/recommended-playlist", state }]}>
        <RecommendedPlaylistView />
      </MemoryRouter>,
    );
    expect(markup).toContain("Daily picks");
    expect(markup).toContain("Test song");
    expect(markup).toContain("Play all");
    expect(markup).toContain("Add Daily picks to your playlists");
    expect(markup).not.toContain("View songs");
  });

  it("provides a way home when a recommendation is unavailable", () => {
    const markup = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/recommended-playlist"]}>
        <RecommendedPlaylistView />
      </MemoryRouter>,
    );
    expect(markup).toContain("This recommendation is unavailable");
    expect(markup).toContain("Return to Home");
  });
});
