import { describe, expect, it } from "vitest";
import type { ListeningEntry } from "@/features/history";
import type { Song } from "@/shared/types";
import { dailyRecommendations, longSongsLast, mixSeeds, personalizedPlaylists, pickPlaylists, recommendationQueries, shortSongs, uniqueSongs } from "./dailyMix";

const song = (id: string, artist = id): Song => ({ id: `yt:${id}`, videoId: id, title: id, artist, source: "youtube" });
const listen = (track: Song): ListeningEntry => ({ id: track.id, day: "2026-11-27", playedAt: 1, song: track });

describe("daily mixes", () => {
  it("uses the most recent distinct artists as seeds", () => {
    const history = [listen(song("a", "Artist")), listen(song("b", "artist")), listen(song("c", "Other")), listen(song("d", "Third"))];
    expect(mixSeeds(history).map((track) => track.id)).toEqual(["yt:a", "yt:c"]);
  });

  it("uses listening, likes, playlists and searches as distinct discovery sources", () => {
    const queries = recommendationQueries("2026-11-27", [listen(song("a", "Heard artist"))],
      [song("b", "Liked artist")], [song("c", "Playlist artist")], ["searched genre"]);
    expect(queries).toEqual(["Heard artist", "Liked artist", "Playlist artist", "searched genre"]);
  });

  it("can build queries from searches or likes alone, skipping duplicate and local sources", () => {
    expect(recommendationQueries("2026-11-27", [], [], [], ["ambient"])).toEqual(["ambient"]);
    expect(recommendationQueries("2026-11-27", [], [song("a", "Artist")],
      [{ ...song("local", "Local"), source: "local" }], ["artist", "jazz"]))
      .toEqual(["Artist", "jazz"]);
  });

  it("rotates discovery choices by day", () => {
    const liked = [song("a", "First"), song("b", "Second")];
    expect(recommendationQueries("2026-11-27", [], liked, [], []))
      .not.toEqual(recommendationQueries("2026-11-28", [], liked, [], []));
  });

  it("uses up to five distinct inspirations, sharing choices across activity types", () => {
    const queries = recommendationQueries("2026-11-27", [listen(song("a", "Heard"))],
      [song("b", "Liked"), song("c", "Another liked")], [song("d", "Playlist")], ["search"]);
    expect(queries).toHaveLength(5);
    expect(queries).toEqual(expect.arrayContaining(["Heard", "Liked", "Another liked", "Playlist", "search"]));
  });

  it("builds five named playlists with twenty unique short songs each", () => {
    const tracks = Array.from({ length: 25 }, (_, index) => ({ ...song(String(index)), duration: 180 }));
    const playlists = personalizedPlaylists("2026-11-27", ["Artist"], [tracks], [listen(tracks[0])]);
    expect(playlists).toHaveLength(5);
    for (const [index, playlist] of playlists.entries()) {
      expect(playlist.name).toBe(`Artist · Mix ${index + 1}`);
      expect(playlist.songs).toHaveLength(20);
      expect(new Set(playlist.songs.map((track) => track.id)).size).toBe(20);
      expect(playlist.songs.some((track) => track.id === tracks[0].id)).toBe(false);
    }
    expect(playlists[0].songs[0].id).not.toBe(playlists[1].songs[0].id);
  });

  it("uses distinct inspirations when available and combines small groups without inventing songs", () => {
    const group = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => ({ ...song(`${prefix}${index}`), duration: 180 }));
    const playlists = personalizedPlaylists("2026-11-27", ["First", "Second"], [group("a", 21), group("b", 21)], []);
    expect(playlists.map((playlist) => playlist.name)).toEqual([
      "First · Mix 1", "Second · Mix 1", "First · Mix 2", "Second · Mix 2", "First · Mix 3",
    ]);
    const combined = personalizedPlaylists("2026-11-27", ["First", "Second"], [group("a", 10), group("b", 10)], []);
    expect(combined).toHaveLength(5);
    expect(combined[0].name).toBe("First & Second · Mix 1");
    expect(combined[0].songs).toHaveLength(20);
    expect(personalizedPlaylists("2026-11-27", ["First"], [group("a", 19)], [])).toEqual([]);
    expect(personalizedPlaylists("2026-11-27", [], [group("a", 20)], [])).toEqual([]);
  });

  it("excludes heard songs and duplicates while mixing search results", () => {
    const heard = song("heard");
    const recommendations = dailyRecommendations("2026-11-27", [
      [heard, song("a"), song("shared")],
      [song("b"), song("shared")],
    ], [listen(heard)]);
    expect(recommendations.map((track) => track.id).sort()).toEqual(["yt:a", "yt:b", "yt:shared"]);
  });

  it("changes the order by day and limits the mix to 24 tracks", () => {
    const group = Array.from({ length: 30 }, (_, index) => song(String(index)));
    const first = dailyRecommendations("2026-11-27", [group], []);
    const next = dailyRecommendations("2026-11-28", [group], []);
    expect(first).toHaveLength(24);
    expect(next).toHaveLength(24);
    expect(first[0].id).not.toBe(next[0].id);
  });

  it("uses known tracks if search returns no unheard songs", () => {
    const heard = song("heard");
    expect(dailyRecommendations("2026-11-27", [[heard, heard]], [listen(heard)])).toEqual([heard]);
    expect(dailyRecommendations("2026-11-27", [[]], [])).toEqual([]);
  });

  it("keeps the first occurrence of repeated songs and filters unknown and long durations", () => {
    const first = { ...song("one", "Artist"), title: "Title", duration: 599 };
    const duplicate = { ...song("another", "artist"), title: "title", duration: 100 };
    const long = { ...song("long"), duration: 600 };
    const unknown = song("unknown");
    expect(uniqueSongs([first, first, duplicate, long])).toEqual([first, long]);
    expect(shortSongs([first, duplicate, long, unknown])).toEqual([first]);
    expect(shortSongs([{ ...first, duration: undefined }, first])).toEqual([first]);
    expect(longSongsLast([long, first, unknown])).toEqual([first, unknown, long]);
  });

  it("builds four daily playlists with ten unique short songs each when enough songs exist", () => {
    const tracks = Array.from({ length: 25 }, (_, index) => ({ ...song(String(index)), duration: 180 }));
    const picks = pickPlaylists(tracks, "2026-11-27");
    expect(picks).toHaveLength(4);
    for (const playlist of picks) {
      expect(playlist).toHaveLength(10);
      expect(new Set(playlist.map((track) => track.id)).size).toBe(10);
      expect(playlist.every((track) => track.duration! < 600)).toBe(true);
    }
    expect(pickPlaylists(tracks.slice(0, 9), "2026-11-27")).toEqual([]);
    expect(new Set(pickPlaylists(tracks.slice(0, 10), "2026-11-27").map((list) => list[0].id)).size).toBe(4);
    expect(pickPlaylists(tracks, "2026-11-28")).not.toEqual(picks);
  });
});
