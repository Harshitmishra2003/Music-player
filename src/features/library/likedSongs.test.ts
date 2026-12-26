import { describe, expect, it } from "vitest";
import type { Song } from "@/shared/types";
import { cleanSong, likedSaveErrorMessage, toggleLikedSongs } from "./likedSongs";

const existing: Song = {
  id: "yt:one", title: "One", artist: "Artist", source: "youtube", videoId: "one",
  src: undefined, thumbnail: undefined, duration: undefined,
};
const next: Song = { id: "yt:two", title: "Two", artist: "Artist", source: "youtube", videoId: "two" };

describe("liked songs", () => {
  it("removes undefined fields from all saved songs when adding a like", () => {
    const result = toggleLikedSongs([existing], next);
    expect(result).toHaveLength(2);
    expect(result[0]).not.toHaveProperty("src");
    expect(result[0]).not.toHaveProperty("thumbnail");
    expect(result[0]).not.toHaveProperty("duration");
    expect(result[1]).toEqual(next);
  });

  it("cleans music-video labels before saving a YouTube song", () => {
    expect(cleanSong({ ...next, title: "Artist - Song - Official Music Video" }).title)
      .toBe("Artist - Song");
  });

  it("removes a liked song and cleans the remaining songs", () => {
    expect(toggleLikedSongs([existing, next], next)).toEqual([
      { id: "yt:one", title: "One", artist: "Artist", source: "youtube", videoId: "one" },
    ]);
  });

  it("explains Firestore permission and connection failures", () => {
    expect(likedSaveErrorMessage({ code: "permission-denied" })).toContain("permissions");
    expect(likedSaveErrorMessage({ code: "unavailable" })).toContain("connection");
  });
});
