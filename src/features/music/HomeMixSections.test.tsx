import { describe, expect, it } from "vitest";
import type { DailyMix } from "@/features/history";
import type { Song } from "@/shared/types";
import {
  dailyMixArchiveEntries, topPickPlaylistsForDay, topPicksArchiveEntries,
} from "./homeMixSections.utils";

const song = (id: string): Song => ({
  id: `yt:${id}`, videoId: id, title: `Song ${id}`, artist: "Singer",
  source: "youtube", duration: 180,
});

const songList = (id: string): Song[] => Array.from({ length: 10 }, (_, index) => song(`${id}-${index}`));

const mix = (day: string, id: string): DailyMix => ({
  day,
  songs: [],
  basedOn: ["Singer"],
  topPicks: [songList(id)],
});

describe("today's Top Picks display", () => {
  it("shows only the current mix day's picks, not the retained daily archive", () => {
    const playlists = topPickPlaylistsForDay([
      mix("2026-12-17", "yesterday"),
      mix("2026-12-18", "today"),
    ], "2026-12-18");

    expect(playlists).toHaveLength(1);
    expect(playlists[0].name).toBe("Top picks");
    expect(playlists[0].songs).toEqual(songList("today"));
  });

  it("shows no picks when today's mix has not been saved or generated", () => {
    expect(topPickPlaylistsForDay([mix("2026-12-17", "yesterday")], "2026-12-18")).toEqual([]);
  });
});

describe("daily mix archive", () => {
  it("shows at most one playlist for each of the latest seven days", () => {
    const mixes = Array.from({ length: 9 }, (_, index): DailyMix => ({
      day: `2026-12-${String(19 - index).padStart(2, "0")}`,
      songs: [],
      basedOn: ["Singer"],
      playlists: [
        { name: `Daily ${index}`, songs: [song(`daily-${index}`)] },
        { name: `Extra ${index}`, songs: [song(`extra-${index}`)] },
      ],
    }));

    const entries = dailyMixArchiveEntries(mixes);

    expect(entries).toHaveLength(7);
    expect(entries.map(({ day }) => day)).toEqual([
      "2026-12-19", "2026-12-18", "2026-12-17", "2026-12-16",
      "2026-12-15", "2026-12-14", "2026-12-13",
    ]);
    expect(entries.every(({ playlist }) => playlist.name.startsWith("Daily "))).toBe(true);
  });
});

describe("Top picks archive", () => {
  it("shows one pick playlist from each of the latest seven days", () => {
    const mixes = Array.from({ length: 9 }, (_, index): DailyMix => ({
      ...mix(`2026-12-${String(19 - index).padStart(2, "0")}`, `top-${index}`),
      topPicks: [songList(`top-${index}`), songList(`extra-${index}`)],
    }));

    const entries = topPicksArchiveEntries(mixes);

    expect(entries).toHaveLength(7);
    expect(entries.map(({ day }) => day)).toEqual([
      "2026-12-19", "2026-12-18", "2026-12-17", "2026-12-16",
      "2026-12-15", "2026-12-14", "2026-12-13",
    ]);
    expect(entries.map(({ playlist }) => playlist.songs[0].videoId))
      .toEqual(["top-0-0", "top-1-0", "top-2-0", "top-3-0", "top-4-0", "top-5-0", "top-6-0"]);
    expect(entries.map(({ playlist }) => playlist.songs.length)).toEqual(Array(7).fill(10));
  });
});
