import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Song } from "@/shared/types";
import {
  clearActivityStats, getActivityStats, rankWeeklyPlaySongs, recordPlayCount, recordSearchCount,
} from "./stats";
import type { DailyPlayRecord } from "./stats";

const values = new Map<string, string>();
const storage: Storage = {
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: (key) => values.get(key) ?? null,
  key: (index) => [...values.keys()][index] ?? null,
  removeItem: (key) => { values.delete(key); },
  setItem: (key, value) => { values.set(key, value); },
};

const track = (id: string, artist: string): Song => ({
  id: `yt:${id}`, videoId: id, title: `Song ${id}`, artist, source: "youtube", artistChannelType: "topic",
});

beforeEach(() => {
  values.clear();
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => vi.unstubAllGlobals());

describe("local activity stats", () => {
  it("counts plays and searches per user and day, merging normalized search and artist names", () => {
    const now = new Date(2026, 11, 18, 12);
    recordPlayCount("user-a", track("one", "A. R. Rahman"), now);
    recordPlayCount("user-a", track("one", "A. R. Rahman"), now);
    recordPlayCount("user-a", track("two", "AR Rahman"), now);
    recordPlayCount("user-b", track("other", "Other Singer"), now);
    recordSearchCount("user-a", " Jazz ", now);
    recordSearchCount("user-a", "jazz", now);
    recordSearchCount("user-a", "Arijit Singh", now);

    expect(getActivityStats("user-a", now)).toEqual({
      topSearches: ["Jazz", "Arijit Singh"],
      topHeardArtists: ["A. R. Rahman"],
      heardSongIds: ["yt:one", "yt:two"],
      collectionListenCount: 3,
    });
    expect(getActivityStats("user-b", now).topHeardArtists).toEqual(["Other Singer"]);
  });

  it("keeps activity for 15 days and prunes older daily records", () => {
    const now = new Date(2026, 11, 18, 12);
    const old = new Date(now);
    old.setDate(old.getDate() - 15);
    recordPlayCount("user-a", track("old", "Old Singer"), old);
    recordPlayCount("user-a", track("recent", "Recent Singer"), now);

    expect(getActivityStats("user-a", now).heardSongIds).toEqual(["yt:recent"]);
    const saved = JSON.parse(values.get("musicplayer:activity-stats:v1:user-a") ?? "{}");
    expect(Object.keys(saved.days)).toEqual(["2026-12-18"]);
  });

  it("ignores non-YouTube plays, empty searches, and signed-out users", () => {
    const local = { ...track("local", "Singer"), source: "local" as const };
    recordPlayCount("user-a", local);
    recordPlayCount("", track("signed-out", "Singer"));
    recordSearchCount("user-a", "  ");
    recordSearchCount("", "query");
    expect(values.size).toBe(0);
  });

  it("clears the current user's offline fallback counts without affecting other users", () => {
    const now = new Date(2026, 11, 18, 12);
    recordPlayCount("user-a", track("one", "Singer"), now);
    recordPlayCount("user-b", track("two", "Other"), now);
    clearActivityStats("user-a");
    expect(getActivityStats("user-a", now).collectionListenCount).toBe(0);
    expect(getActivityStats("user-b", now).collectionListenCount).toBe(1);
  });

  it("does not learn label channels as artists but can infer an artist from a label upload title", () => {
    const now = new Date(2026, 11, 18, 12);
    recordPlayCount("user-a", track("label", "T-Series"), now);
    recordPlayCount("user-a", {
      ...track("label-title", "Zee Music Company"),
      title: "Arijit Singh - Song",
      artistChannelType: "other",
    }, now);
    expect(getActivityStats("user-a", now).topHeardArtists).toEqual(["Arijit Singh"]);
  });

  it("ranks weekly songs from the seven most recent mix-day documents", () => {
    const records: Array<{ day: string; songs: Record<string, DailyPlayRecord> }> = [
      { day: "2026-12-18", songs: { one: { videoId: "one", title: "One", artist: "A", duration: 180, count: 2 } } },
      { day: "2026-12-12", songs: { two: { videoId: "two", title: "Two", artist: "B", duration: 200, count: 9 } } },
      { day: "2026-12-11", songs: { old: { videoId: "old", title: "Old", artist: "C", duration: 180, count: 20 } } },
    ];
    expect(rankWeeklyPlaySongs(records, "2026-12-18").map((song) => song.videoId)).toEqual(["two", "one"]);
  });
});
