import { describe, expect, it } from "vitest";
import type { Song } from "@/shared/types";
import {
  dailyPlaylists, longSongsLast, mergePlaylists, mixCount, rotation, shortSongs, songKey, topPicks,
  weekStart, weekendReplay, weeklyPlaylists,
} from "./dailyMix";
import type { SongGroup } from "./dailyMix";

const song = (id: string, artist: string, title = `Song ${id}`, duration = 180): Song => ({
  id: `yt:${id}`, videoId: id, title, artist, source: "youtube", duration,
});

function group(tier: SongGroup["tier"], singer: string, prefix: string, count: number): SongGroup {
  return {
    tier, name: singer || prefix, singer,
    songs: Array.from({ length: count }, (_, index) =>
      song(`${prefix}-${index}`, singer || `Artist ${prefix}-${index}`)),
  };
}

function verifyPlaylist(songs: Song[], count: number, capRatio = 0.2): void {
  expect(songs).toHaveLength(count);
  expect(new Set(songs.map((track) => track.videoId)).size).toBe(count);
  expect(new Set(songs.map((track) => songKey(track))).size).toBe(count);
  expect(songs.every((track) => track.duration! >= 90 && track.duration! <= 480)).toBe(true);
  const singers = new Map<string, number>();
  songs.forEach((track) => singers.set(track.artist, (singers.get(track.artist) ?? 0) + 1));
  expect([...singers.values()].every((value) => value <= Math.floor(count * capRatio))).toBe(true);
  for (let index = 1; index < songs.length; index += 1) {
    expect(songs[index].artist).not.toBe(songs[index - 1].artist);
  }
}

describe("playlist generation", () => {
  const groups = [
    ...Array.from({ length: 5 }, (_, index) => group("Favourite", `Singer ${index}`, `fav${index}`, 40)),
    ...Array.from({ length: 5 }, (_, index) => group("Searched", `Search singer ${index}`, `search${index}`, 40)),
    ...Array.from({ length: 5 }, (_, index) => group("Heard", `Heard singer ${index}`, `heard${index}`, 40)),
    group("Discover", "", "discovery", 60),
  ];

  it("counts mixes from collection size with a maximum of six", () => {
    expect(mixCount(0)).toBe(4);
    expect(mixCount(24)).toBe(4);
    expect(mixCount(25)).toBe(5);
    expect(mixCount(1000)).toBe(6);
  });

  it("uses a stable hash for string rotation seeds", () => {
    expect(rotation("2026-12-18-top-0", 37)).not.toBe(0);
    expect(rotation("2026-12-18-top-0", 37)).not.toBe(rotation("2026-12-19-top-0", 37));
  });

  it("builds rotating daily mixes with distinct songs, favourite priority, and artist caps", () => {
    const first = dailyPlaylists("2026-12-18", groups, 25);
    const next = dailyPlaylists("2026-12-19", groups, 25);
    expect(first).toHaveLength(5);
    first.forEach((playlist) => verifyPlaylist(playlist.songs, 20, 0.25));
    const all = first.flatMap((playlist) => playlist.songs);
    expect(new Set(all.map((track) => track.videoId)).size).toBe(all.length);
    expect(first[0].songs.filter((track) => track.artist.startsWith("Singer "))).toHaveLength(8);
    expect(first[0].songs.map((track) => track.videoId)).not.toEqual(next[0].songs.map((track) => track.videoId));
  });

  it("builds three disjoint weekly playlists", () => {
    const lists = weeklyPlaylists("2026-12-14", groups);
    expect(lists.map(({ name }) => name)).toEqual([
      "Weekly Top Songs", "Your Singers This Week", "Weekly Discoveries",
    ]);
    lists.forEach((playlist) => verifyPlaylist(playlist.songs, 20));
    const all = lists.flatMap((playlist) => playlist.songs);
    expect(new Set(all.map((track) => track.videoId)).size).toBe(all.length);
  });

  it("merges weekly categories into one capped weekly playlist", () => {
    const weeklyArchive = mergePlaylists(
      "Weekly playlist", "2026-12-14", weeklyPlaylists("2026-12-14", groups),
    );
    expect(weeklyArchive?.name).toBe("Weekly playlist");
    verifyPlaylist(weeklyArchive!.songs, 20);
  });

  it("limits overlap between weekly playlists and daily mixes to twenty percent", () => {
    const daily = dailyPlaylists("2026-12-18", groups, 0).flatMap((playlist) => playlist.songs);
    const weekly = weeklyPlaylists("2026-12-14", groups, [daily]).flatMap((playlist) => playlist.songs);
    const dailyIds = new Set(daily.map((track) => track.videoId));
    const overlap = weekly.filter((track) => dailyIds.has(track.videoId)).length;
    expect(overlap).toBeLessThanOrEqual(Math.floor(weekly.length * 0.2));
  });

  it("builds a weekend replay without repeating the daily or earlier weekly songs", () => {
    const daily = dailyPlaylists("2026-12-18", groups, 0).map((playlist) => playlist.songs);
    const previousWeekly = weeklyPlaylists("2026-12-14", groups).flatMap((playlist) => playlist.songs);
    const replay = weekendReplay("2026-12-14", groups, daily, previousWeekly);
    expect(replay?.name).toBe("Weekend Replay");
    expect(replay?.songs).toHaveLength(20);
    const reserved = new Set([...daily, previousWeekly].flat().map((track) => track.videoId));
    expect(replay?.songs.every((track) => !reserved.has(track.videoId))).toBe(true);
  });

  it("builds four top-pick lists without repeats across lists or any daily mix", () => {
    const daily = dailyPlaylists("2026-12-18", groups, 0);
    const picks = topPicks("2026-12-18", groups, daily.map((playlist) => playlist.songs));
    expect(picks).toHaveLength(4);
    expect(picks[0][0].artist.startsWith("Singer ")).toBe(true);
    picks.forEach((playlist) => {
      expect(playlist.length).toBeGreaterThanOrEqual(8);
      expect(playlist.length).toBeLessThanOrEqual(9);
      verifyPlaylist(playlist, playlist.length);
    });
    const pickedIds = picks.flatMap((playlist) => playlist.map((track) => track.videoId));
    expect(new Set(pickedIds).size).toBe(pickedIds.length);
    expect(pickedIds.some((id) => daily.some((playlist) => playlist.songs.some((track) => track.videoId === id)))).toBe(false);
  });

  it("rotates the first top-pick position between mix days", () => {
    const first = topPicks("2026-12-18", groups, []);
    const next = topPicks("2026-12-19", groups, []);
    expect(first[0][0].videoId).not.toBe(next[0][0].videoId);
  });

  it("builds only language and trending style picks for new users without chosen singers", () => {
    const newUserGroups = [
      ...groups.filter((item) => item.tier !== "Favourite"),
      group("Trending", "", "trending", 30),
    ];
    const picks = topPicks("2026-12-18", newUserGroups, []);
    expect(picks).toHaveLength(2);
    picks.forEach((list) => {
      expect(list.length).toBeGreaterThanOrEqual(8);
      expect(list.length).toBeLessThanOrEqual(9);
      verifyPlaylist(list, list.length);
    });
  });

  it("normalises title variants and artist aliases for song identity", () => {
    const first = song("one", "Sony Music", "A. R. Rahman - Song Name (Official Video) | T-Series");
    const duplicate = song("two", "T-Series", "AR Rahman - Song Name lyrics (slowed remix) (From Film)");
    expect(songKey(first, "A. R. Rahman")).toBe(songKey(duplicate, "AR Rahman"));
    expect(shortSongs([first, duplicate])).toEqual([first]);
  });

  it("includes songs from ninety seconds through eight minutes in mix candidates", () => {
    const short = song("short", "Singer");
    const minBoundary = song("min", "Singer", "Minimum", 90);
    const maxBoundary = song("max", "Singer", "Maximum", 480);
    const tooShort = song("too-short", "Singer", "Too short", 89);
    const tooLong = song("too-long", "Singer", "Too long", 481);
    const unknown = { ...song("unknown", "Singer"), duration: undefined };
    expect(shortSongs([short, minBoundary, maxBoundary, tooShort, tooLong, unknown]))
      .toEqual([short, minBoundary, maxBoundary]);
    expect(longSongsLast([tooLong, short, unknown])).toEqual([short]);
  });

  it("starts weekly playlists on Monday", () => {
    expect(weekStart("2026-12-18")).toBe("2026-12-14");
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });
});
