import { describe, expect, it } from "vitest";
import type { DailyMix } from "@/features/history";
import type { Song } from "@/shared/types";
import { topPickPlaylistsForDay } from "./homeMixSections.utils";

const song = (id: string): Song => ({
  id: `yt:${id}`, videoId: id, title: `Song ${id}`, artist: "Singer",
  source: "youtube", duration: 180,
});

const mix = (day: string, id: string): DailyMix => ({
  day,
  songs: [],
  basedOn: ["Singer"],
  topPicks: [[song(id)]],
});

describe("today's Top Picks display", () => {
  it("shows only the current mix day's picks, not the retained daily archive", () => {
    const playlists = topPickPlaylistsForDay([
      mix("2026-12-17", "yesterday"),
      mix("2026-12-18", "today"),
    ], "2026-12-18");

    expect(playlists).toHaveLength(1);
    expect(playlists[0].name).toBe("Your singers today");
    expect(playlists[0].songs).toEqual([song("today")]);
  });

  it("shows no picks when today's mix has not been saved or generated", () => {
    expect(topPickPlaylistsForDay([mix("2026-12-17", "yesterday")], "2026-12-18")).toEqual([]);
  });
});
