import type { ListeningEntry } from "@/features/history";
import type { Song } from "@/shared/types";

export function mixSeeds(history: ListeningEntry[]): Song[] {
  const artists = new Set<string>();
  const seeds: Song[] = [];
  for (const { song } of history) {
    const key = (song.artist || song.title).trim().toLowerCase();
    if (!key || artists.has(key)) continue;
    artists.add(key);
    seeds.push(song);
    if (seeds.length === 2) break;
  }
  return seeds;
}

export function dailyRecommendations(day: string, groups: Song[][], history: ListeningEntry[]): Song[] {
  const seen = new Set(history.map((entry) => entry.song.id));
  const result: Song[] = [];
  const offset = Number(day.replaceAll("-", "")) || 0;
  const rotated = groups.map((group) => group.length
    ? [...group.slice(offset % group.length), ...group.slice(0, offset % group.length)]
    : []);
  const longest = Math.max(0, ...rotated.map((group) => group.length));
  for (let i = 0; i < longest && result.length < 24; i += 1) {
    for (const group of rotated) {
      const song = group[i];
      if (song && !seen.has(song.id)) {
        seen.add(song.id);
        result.push(song);
        if (result.length === 24) break;
      }
    }
  }
  if (!result.length) {
    const added = new Set<string>();
    for (let i = 0; i < longest && result.length < 24; i += 1) {
      for (const group of rotated) {
        const track = group[i];
        if (track && !added.has(track.id)) {
          added.add(track.id);
          result.push(track);
          if (result.length === 24) break;
        }
      }
    }
  }
  return result;
}
