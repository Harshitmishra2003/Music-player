import { describe, expect, it } from "vitest";
import type { ListeningEntry } from "@/features/history";
import type { Song } from "@/shared/types";
import { dailyRecommendations, mixSeeds } from "./dailyMix";

const song = (id: string, artist = id): Song => ({ id: `yt:${id}`, videoId: id, title: id, artist, source: "youtube" });
const listen = (track: Song): ListeningEntry => ({ id: track.id, day: "2026-11-27", playedAt: 1, song: track });

describe("daily mixes", () => {
  it("uses the most recent distinct artists as seeds", () => {
    const history = [listen(song("a", "Artist")), listen(song("b", "artist")), listen(song("c", "Other")), listen(song("d", "Third"))];
    expect(mixSeeds(history).map((track) => track.id)).toEqual(["yt:a", "yt:c"]);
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
});
