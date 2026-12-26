import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Song } from "@/shared/types";
import { cleanSongTitle } from "@/shared/songTitle";
import { LikeButton, TrackList } from "./parts";

const library = vi.hoisted(() => ({ liked: false }));
vi.mock("@/features/library", () => ({
  useLibrary: () => ({ isLiked: () => library.liked, toggleLike: vi.fn() }),
}));
vi.mock("@/features/player", () => ({
  usePlayer: () => ({ current: null, playing: false, playQueue: vi.fn() }),
}));

const song: Song = { id: "yt:one", title: "Song", artist: "Artist", source: "youtube", videoId: "one" };

describe("LikeButton", () => {
  it("shows a highlighted heart for a liked song", () => {
    library.liked = true;
    const markup = renderToStaticMarkup(<LikeButton song={song} />);
    expect(markup).toContain('class="icon-btn like on ');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-label="Remove from Liked songs"');
    expect(markup).toContain("M12 20s-7-4.4-7-10");
  });

  it("shows an unhighlighted heart for an unliked song", () => {
    library.liked = false;
    const markup = renderToStaticMarkup(<LikeButton song={song} />);
    expect(markup).not.toContain("like on");
    expect(markup).toContain('aria-pressed="false"');
    expect(markup).toContain('aria-label="Add to Liked songs"');
  });
});

describe("TrackList", () => {
  it("cleans legacy video wording in playlist and search track titles", () => {
    const markup = renderToStaticMarkup(
      <TrackList
        songs={[{ ...song, title: "Artist - Song (Official Music Video)", duration: 180 }]}
        source={{ id: "playlist:one", name: "Playlist" }}
      />,
    );

    expect(markup).toContain("<b>Artist - Song</b>");
    expect(markup).not.toContain("Official Music Video");
    expect(markup).toContain('aria-label="More options for Artist - Song"');
  });

  it("removes a video label between title details in existing playlists", () => {
    const markup = renderToStaticMarkup(
      <TrackList
        songs={[{ ...song, title: "So High | Official Music Video | Sidhu Moose Wala ft. BYG BYRD | Humble Music", duration: 234 }]}
        source={{ id: "playlist:one", name: "Playlist" }}
      />,
    );

    expect(markup).toContain("<b>So High | Sidhu Moose Wala ft. BYG BYRD | Humble Music</b>");
    expect(markup).not.toContain("Official Music Video");
  });

  it("preserves title details that contain more than the video label", () => {
    expect(cleanSongTitle("Song | Official Music Video Director | Artist"))
      .toBe("Song | Official Music Video Director | Artist");
  });

  it("removes resolution and video labels while preserving song details", () => {
    expect(cleanSongTitle("Rabb Wangu (8K Full Video) : Jass Manak"))
      .toBe("Rabb Wangu : Jass Manak");
    expect(cleanSongTitle("Seet Lehar (8K Special Edition) - Filmy"))
      .toBe("Seet Lehar (Special Edition) - Filmy");
    expect(cleanSongTitle("Song | 4K Video | Artist")).toBe("Song | Artist");
    expect(cleanSongTitle("Song 4K Video | Artist")).toBe("Song | Artist");
    expect(cleanSongTitle("Song - Video 4K")).toBe("Song");
    expect(cleanSongTitle("Song - 2 k Video")).toBe("Song");
    expect(cleanSongTitle("Song | 4K")).toBe("Song");
    expect(cleanSongTitle("Song 8K Remastered")).toBe("Song Remastered");
    expect(cleanSongTitle("Song 24K Gold")).toBe("Song 24K Gold");
  });

  it("cleans resolution labels when displaying existing playlist tracks", () => {
    const markup = renderToStaticMarkup(
      <TrackList
        songs={[{ ...song, title: "Rabb Wangu (8K Full Video) : Jass Manak", duration: 180 }]}
        source={{ id: "playlist:one", name: "Playlist" }}
      />,
    );
    expect(markup).toContain("<b>Rabb Wangu : Jass Manak</b>");
  });
});
