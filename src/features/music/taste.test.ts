import { describe, expect, it } from "vitest";
import {
  applyTaste, applyTasteEvent, decayTaste, emptyTaste, migrateOfflineActivity,
} from "./taste";
import type { Song } from "@/shared/types";

const song: Song = {
  id: "yt:one", videoId: "one", title: "Song", artist: "Singer A",
  source: "youtube", duration: 180, language: "hi",
};

describe("taste learning", () => {
  it("applies listen, search-play, completion, like, playlist, skip, and search weights", () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    const searchedPlay = applyTasteEvent(emptyTaste(now), { type: "listen", song, fromSearch: true }, now);
    expect(searchedPlay.artists["singer a"]).toBe(5);
    expect(searchedPlay.languages.hi).toBe(5);
    expect(applyTasteEvent(emptyTaste(now), { type: "completed", song }, now).artists["singer a"]).toBe(3);
    expect(applyTasteEvent(emptyTaste(now), { type: "like", song }, now).artists["singer a"]).toBe(3);
    expect(applyTasteEvent(emptyTaste(now), { type: "playlist-add", song }, now).artists["singer a"]).toBe(2);
    expect(applyTasteEvent(emptyTaste(now), { type: "skip", song }, now).artists["singer a"]).toBe(-1);
    expect(applyTasteEvent(emptyTaste(now), { type: "search", query: "  HINDI  " }, now).searches.hindi).toBe(1);
  });

  it("caps each song at three taste events per mix day", () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    let profile = emptyTaste(now);
    profile = applyTasteEvent(profile, { type: "listen", song }, now);
    profile = applyTasteEvent(profile, { type: "like", song }, now);
    profile = applyTasteEvent(profile, { type: "completed", song }, now);
    const capped = applyTasteEvent(profile, { type: "playlist-add", song }, now);
    expect(capped.artists["singer a"]).toBe(8);
    expect(capped.dailySongCounts).toEqual({ "2026-12-18": { one: 3 } });
  });

  it("decays learned artists daily but keeps chosen singers at their baseline", () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    const profile = {
      ...emptyTaste(now - 24 * 60 * 60_000),
      artists: { "singer a": 10, "singer b": 3 },
      chosenArtists: ["singer a"],
    };
    const decayed = decayTaste(profile, now);
    expect(decayed.artists["singer a"]).toBe(9);
    expect(decayed.artists["singer b"]).toBeCloseTo(2.7);
    expect(applyTaste(profile, { artist: "singer b", weight: 1 }, now).artists["singer b"]).toBeCloseTo(3.7);
  });

  it("migrates offline activity once and canonicalizes artist aliases", () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    const migrated = migrateOfflineActivity(emptyTaste(now), {
      topHeardArtists: ["A. R. Rahman"], topSearches: ["  Jazz "],
    }, now);
    expect(migrated.artists["ar rahman"]).toBe(2);
    expect(migrated.searches.jazz).toBe(1);
    expect(migrated.migratedActivityStats).toBe(true);
    expect(migrateOfflineActivity(migrated, {
      topHeardArtists: ["Other Singer"], topSearches: ["rock"],
    }, now)).toBe(migrated);
  });
});
