import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Song } from "@/shared/types";
import { LikeButton } from "./parts";

const library = vi.hoisted(() => ({ liked: false }));
vi.mock("@/features/library", () => ({
  useLibrary: () => ({ isLiked: () => library.liked, toggleLike: vi.fn() }),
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
