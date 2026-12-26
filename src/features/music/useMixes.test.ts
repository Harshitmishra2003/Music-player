import { describe, expect, it, vi } from "vitest";
import type { DailyMix, DailyPlaylist, WeeklyMix } from "@/features/history";
import type { Song } from "@/shared/types";
import { YouTubeQuotaError, YouTubeSearchLimitError } from "./youtube";
import {
  generateMixes, isVerifiedSingerSong, preferenceSetKey, RULES_VERSION,
} from "./useMixes";

const song = (id: string): Song => ({
  id: `yt:${id}`, videoId: id, title: `Song ${id}`, artist: "Singer A",
  source: "youtube", duration: 180, artistChannelType: "topic",
});

const playlists: DailyPlaylist[] = Array.from({ length: 3 }, (_, listIndex) => ({
  name: `Saved ${listIndex}`,
  songs: Array.from({ length: 10 }, (_, songIndex) => ({
    ...song(`${listIndex}-${songIndex}`), artist: `Saved Artist ${songIndex % 5}`,
  })),
}));

describe("mix generation preflight", () => {
  it("normalizes singer and language preference sets for cache matching", () => {
    expect(preferenceSetKey(["Singer A", "Singer B"], ["hi", "ta"]))
      .toBe(preferenceSetKey(["Singer B", "Singer A"], ["ta", "hi"]));
    expect(preferenceSetKey(["Singer A"], ["hi"])).not.toBe(preferenceSetKey(["Singer B"], ["hi"]));
  });

  it("keeps the saved daily playlist unchanged across refreshes without YouTube requests", async () => {
    const savedMix: DailyMix = {
      day: "2026-12-19", songs: playlists[0].songs, basedOn: ["Singer A", "Singer B"],
      playlists, topPicks: Array.from({ length: 4 }, (_, index) =>
        Array.from({ length: 8 }, (_, songIndex) => song(`pick-${index}-${songIndex}`))),
      rulesVersion: RULES_VERSION, singers: ["Singer B", "Singer A"], languages: ["ta", "hi"],
    };
    const savedWeeklyMix: WeeklyMix = {
      weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION,
      singers: ["Singer A", "Singer B"], languages: ["hi", "ta"],
    };
    const search = vi.fn(async () => []);
    const trending = vi.fn(async () => []);
    const result = await generateMixes({
      uid: "saved-user", today: "2026-12-19", currentWeek: "2026-12-14",
      singerNames: ["Singer A", "Singer B"], languages: ["hi", "ta"], singerLanguages: ["ta", "hi"],
      manualRegion: "", searches: [], heardArtists: [],
      playedSongs: [], likedSongs: [], collectionCount: 0, savedMix, savedWeeklyMix, force: true,
      softRefresh: true, playedSongIds: [],
      key: "saved-mix-no-network-test", saveMix: vi.fn(async () => {}),
      saveWeeklyMix: vi.fn(async (mix: WeeklyMix) => mix),
    }, { search, trending, weeklyPlays: vi.fn(async () => []) });
    expect(result.dailyPlaylists).toBe(playlists);
    expect(result.weeklyPlaylists).toBe(playlists);
    expect(result.topPicks).toHaveLength(1);
    expect(result.topPicks[0]).toHaveLength(10);
    expect(search).not.toHaveBeenCalled();
    expect(trending).not.toHaveBeenCalled();
  });

  it("counts a song as a favourite only when its singer is in the title or artist channel", () => {
    expect(isVerifiedSingerSong(song("1"), "Singer A")).toBe(true);
    expect(isVerifiedSingerSong({ ...song("2"), artist: "T-Series", title: "Movie Song" }, "Singer A")).toBe(false);
    expect(isVerifiedSingerSong({
      ...song("3"), artist: "A. R. Rahman", artistChannelType: "topic",
    }, "AR Rahman")).toBe(true);
    expect(isVerifiedSingerSong({
      ...song("4"), artist: "Singer A", artistChannelType: "other",
    }, "Singer A")).toBe(false);
  });

  it("keeps today's saved playlist unchanged after a soft-refresh threshold", async () => {
    const search = vi.fn(async () => []);
    const result = await generateMixes({
      uid: "soft-refresh-user", today: "2026-12-19", currentWeek: "2026-12-14",
      singerNames: ["Singer A"], languages: ["hi"], singerLanguages: ["hi"],
      manualRegion: "", searches: [], heardArtists: [], playedSongs: [], likedSongs: [],
      collectionCount: 0, savedMix: {
        day: "2026-12-19", songs: playlists[0].songs, basedOn: ["Singer A"],
        playlists, topPicks: Array.from({ length: 4 }, (_, index) =>
          Array.from({ length: 8 }, (_, songIndex) => song(`soft-pick-${index}-${songIndex}`))),
        rulesVersion: RULES_VERSION, singers: ["Singer A"], languages: ["hi"],
      },
      savedWeeklyMix: {
        weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION, singers: ["Singer A"], languages: ["hi"],
      },
      force: false, softRefresh: true, playedSongIds: [playlists[0].songs[0].id],
      currentSong: playlists[0].songs[1], key: "soft-refresh-cache-test",
      saveMix: vi.fn(async () => {}), saveWeeklyMix: vi.fn(async (mix: WeeklyMix) => mix),
    }, { search, trending: vi.fn(async () => []), weeklyPlays: vi.fn(async () => []) });
    expect(search).not.toHaveBeenCalled();
    expect(result.dailyPlaylists).toBe(playlists);
    expect(result.dailyPlaylists.every((playlist) => playlist.songs.length >= 10 && playlist.songs.length <= 20)).toBe(true);
  });

  it("does not rebuild today's valid daily mixes when saved Top Picks are incomplete", async () => {
    const savedMix: DailyMix = {
      day: "2026-12-19", songs: playlists[0].songs, basedOn: ["Singer A"],
      playlists, topPicks: [], rulesVersion: RULES_VERSION - 1, singers: ["Singer A"], languages: ["hi"],
    };
    const search = vi.fn(async () => []);
    const result = await generateMixes({
      uid: "locked-daily-user", today: "2026-12-19", currentWeek: "2026-12-14",
      singerNames: ["Singer A"], languages: ["hi"], singerLanguages: ["hi"],
      manualRegion: "", searches: [], heardArtists: [], playedSongs: [], likedSongs: [],
      collectionCount: 0, savedMix, savedWeeklyMix: {
        weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION,
        singers: ["Singer A"], languages: ["hi"],
      },
      force: true, softRefresh: true, playedSongIds: [], key: "locked-daily-mix-test",
      saveMix: vi.fn(async () => {}), saveWeeklyMix: vi.fn(async (mix: WeeklyMix) => mix),
    }, { search, trending: vi.fn(async () => []), weeklyPlays: vi.fn(async () => []) });

    expect(result.dailyPlaylists).toBe(playlists);
    expect(result.topPicks).toEqual([]);
    expect(search).not.toHaveBeenCalled();
  });

  it("keeps the weekly playlist unchanged on Friday despite preference and rules changes", async () => {
    const savedMix: DailyMix = {
      day: "2026-12-18", songs: playlists[0].songs, basedOn: ["Singer A"],
      playlists, topPicks: Array.from({ length: 4 }, (_, index) =>
        Array.from({ length: 8 }, (_, songIndex) => ({
          ...song(`weekend-pick-${index}-${songIndex}`), artist: `Weekend Artist ${songIndex % 5}`,
        }))),
      rulesVersion: RULES_VERSION, singers: ["Singer A"], languages: ["hi"],
    };
    const savedWeeklyMix: WeeklyMix = {
      weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION - 1,
      singers: ["Previous singer"], languages: ["en"],
    };
    const search = vi.fn(async () => []);
    const trending = vi.fn(async () => []);
    const saveWeeklyMix = vi.fn(async (mix: WeeklyMix) => mix);
    const weeklyPlays = vi.fn(async () => []);
    const result = await generateMixes({
      uid: "weekend-user", today: "2026-12-18", currentWeek: "2026-12-14",
      singerNames: ["Singer A"], languages: ["hi"], singerLanguages: ["hi"],
      manualRegion: "", searches: [], heardArtists: [], playedSongs: [], likedSongs: [],
      collectionCount: 0, savedMix, savedWeeklyMix, force: false, softRefresh: false,
      playedSongIds: [], key: "weekly-friday-test", saveMix: vi.fn(async () => {}), saveWeeklyMix,
    }, { search, trending, weeklyPlays });
    expect(result.weeklyPlaylists).toBe(playlists);
    expect(search).not.toHaveBeenCalled();
    expect(trending).not.toHaveBeenCalled();
    expect(weeklyPlays).not.toHaveBeenCalled();
    expect(saveWeeklyMix).not.toHaveBeenCalled();
  });

  it("creates a new week and displays the canonical result if another client saved first", async () => {
    const savedMix: DailyMix = {
      day: "2026-12-21", songs: playlists[0].songs, basedOn: ["Singer A"], playlists,
    };
    const oldWeek: WeeklyMix = {
      weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION, singers: ["Singer A"], languages: ["hi"],
    };
    const canonical: WeeklyMix = { ...oldWeek, weekStart: "2026-12-21" };
    const candidates = Array.from({ length: 200 }, (_, index) => ({
      ...song(`new-week-${index}`), artist: `Artist ${index % 10}`,
    }));
    const saveWeeklyMix = vi.fn(async (mix: WeeklyMix) => ({ ...canonical, weekStart: mix.weekStart }));
    const result = await generateMixes({
      uid: "new-week-user", today: "2026-12-21", currentWeek: "2026-12-21",
      singerNames: ["Singer A"], languages: ["hi"], singerLanguages: ["hi"],
      manualRegion: "", searches: [], heardArtists: [], playedSongs: [], likedSongs: [],
      collectionCount: 0, savedMix, savedWeeklyMix: oldWeek, force: false, softRefresh: false,
      playedSongIds: [], key: "new-week-test", saveMix: vi.fn(async () => {}), saveWeeklyMix,
    }, {
      search: vi.fn(async () => candidates), trending: vi.fn(async () => []), weeklyPlays: vi.fn(async () => []),
    });

    expect(saveWeeklyMix).toHaveBeenCalledOnce();
    expect(saveWeeklyMix.mock.calls[0][0].weekStart).toBe("2026-12-21");
    expect(result.weeklyPlaylists).toBe(canonical.playlists);
  });

  it("does not display an incomplete weekly mix that cannot be saved", async () => {
    const candidates = Array.from({ length: 20 }, (_, index) => ({
      ...song(`incomplete-${index}`), artist: `Artist ${index % 5}`,
    }));
    const saveWeeklyMix = vi.fn(async (mix: WeeklyMix) => mix);
    const result = await generateMixes({
      uid: "incomplete-user", today: "2026-12-21", currentWeek: "2026-12-21",
      singerNames: [], languages: [], singerLanguages: [], manualRegion: "", searches: [],
      heardArtists: [], playedSongs: [], likedSongs: [], collectionCount: 0,
      savedMix: { day: "2026-12-21", songs: playlists[0].songs, basedOn: [], playlists },
      force: false, softRefresh: false, playedSongIds: [], key: "incomplete-week-test",
      saveMix: vi.fn(async () => {}), saveWeeklyMix,
    }, {
      search: vi.fn(async () => candidates), trending: vi.fn(async () => []), weeklyPlays: vi.fn(async () => []),
    });
    expect(saveWeeklyMix).not.toHaveBeenCalled();
    expect(result.weeklyPlaylists).toEqual([]);
  });

  it("keeps compatible saved lists visible and stops searching after a quota error", async () => {
    const savedMix: DailyMix = {
      day: "2026-12-18", songs: playlists[0].songs, basedOn: ["Singer A"],
      playlists, topPicks: Array.from({ length: 4 }, (_, index) =>
        Array.from({ length: 8 }, (_, songIndex) => song(`quota-pick-${index}-${songIndex}`))),
      rulesVersion: RULES_VERSION - 1, singers: ["Singer A"], languages: ["hi"],
    };
    const savedWeeklyMix: WeeklyMix = {
      weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION - 1,
      singers: ["Singer A"], languages: ["hi"],
    };
    const search = vi.fn(async (
      _query: string, _language?: string, _budget?: unknown, _ttl?: number, cacheOnly = false,
    ) => {
      if (!cacheOnly) throw new YouTubeQuotaError();
      return [song("cached-after-quota")];
    });
    const trending = vi.fn(async (
      _region?: string, _languages?: string[], _singerLanguages?: string[], cacheOnly = false,
    ) => {
      expect(cacheOnly).toBe(true);
      return [];
    });
    const result = await generateMixes({
      uid: "quota-fallback-user", today: "2026-12-19", currentWeek: "2026-12-14",
      singerNames: ["Singer A"], languages: ["hi"], singerLanguages: ["hi"],
      manualRegion: "", searches: [], heardArtists: [], playedSongs: [], likedSongs: [],
      collectionCount: 0, savedMix, savedWeeklyMix, force: false, softRefresh: false,
      playedSongIds: [], key: "quota-fallback-test",
      saveMix: vi.fn(async () => {}), saveWeeklyMix: vi.fn(async (mix: WeeklyMix) => mix),
    }, { search, trending, weeklyPlays: vi.fn(async () => []) });
    expect(result.dailyPlaylists).toBe(playlists);
    expect(result.weeklyPlaylists).toBe(playlists);
    expect(result.error).toMatch(/quota/i);
    expect(search).toHaveBeenCalledTimes(5);
    expect(search.mock.calls[0][4]).toBe(false);
    expect(search.mock.calls.slice(1).every((call) => call[4] === true)).toBe(true);
    expect(trending).toHaveBeenCalledOnce();
  });

  it("reports the app search cap separately from YouTube API quota exhaustion", async () => {
    const savedMix: DailyMix = {
      day: "2026-12-18", songs: playlists[0].songs, basedOn: ["Singer A"],
      playlists, topPicks: Array.from({ length: 4 }, (_, index) =>
        Array.from({ length: 8 }, (_, songIndex) => song(`limit-pick-${index}-${songIndex}`))),
      rulesVersion: RULES_VERSION - 1, singers: ["Singer A"], languages: ["hi"],
    };
    const savedWeeklyMix: WeeklyMix = {
      weekStart: "2026-12-14", playlists, rulesVersion: RULES_VERSION - 1,
      singers: ["Singer A"], languages: ["hi"],
    };
    const search = vi.fn(async (
      _query: string, _language?: string, _budget?: unknown, _ttl?: number, cacheOnly = false,
    ) => {
      if (!cacheOnly) throw new YouTubeSearchLimitError();
      return [song("cached-after-limit")];
    });
    const result = await generateMixes({
      uid: "search-limit-user", today: "2026-12-19", currentWeek: "2026-12-14",
      singerNames: ["Singer A"], languages: ["hi"], singerLanguages: ["hi"],
      manualRegion: "", searches: [], heardArtists: [], playedSongs: [], likedSongs: [],
      collectionCount: 0, savedMix, savedWeeklyMix, force: false, softRefresh: false,
      playedSongIds: [], key: "search-limit-test",
      saveMix: vi.fn(async () => {}), saveWeeklyMix: vi.fn(async (mix: WeeklyMix) => mix),
    }, {
      search, trending: vi.fn(async () => []), weeklyPlays: vi.fn(async () => []),
    });
    expect(result.dailyPlaylists).toBe(playlists);
    expect(result.error).toMatch(/daily playlist search limit/i);
    expect(result.error).not.toMatch(/youtube api quota is exhausted/i);
    expect(search).toHaveBeenCalledTimes(5);
    expect(search.mock.calls[0][4]).toBe(false);
    expect(search.mock.calls.slice(1).every((call) => call[4] === true)).toBe(true);
  });
});
