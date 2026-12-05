import type { DailyPlaylist, ListeningEntry } from "@/features/history";
import type { Song } from "@/shared/types";

export function uniqueSongs(songs: Song[]): Song[] {
  const ids = new Set<string>();
  const titles = new Set<string>();
  return songs.filter((song) => {
    const title = `${song.title.trim().toLowerCase()}|${song.artist.trim().toLowerCase()}`;
    if (ids.has(song.id) || titles.has(title)) return false;
    ids.add(song.id);
    titles.add(title);
    return true;
  });
}

export function shortSongs(songs: Song[]): Song[] {
  return uniqueSongs(songs.filter((song) => song.duration !== undefined && song.duration > 0 && song.duration < 600));
}

export function longSongsLast(songs: Song[]): Song[] {
  return [...songs.filter((song) => !song.duration || song.duration < 600),
    ...songs.filter((song) => (song.duration ?? 0) >= 600)];
}

export function pickPlaylists(songs: Song[], day: string): Song[][] {
  const tracks = shortSongs(songs);
  if (tracks.length < 10) return [];
  const offset = (Number(day.replaceAll("-", "")) || 0) % tracks.length;
  const rotated = [...tracks.slice(offset), ...tracks.slice(0, offset)];
  return Array.from({ length: 4 }, (_, index) =>
    Array.from({ length: 10 }, (_, position) => rotated[(index * Math.floor(rotated.length / 4) + position) % rotated.length]));
}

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

export function recommendationQueries(day: string, history: ListeningEntry[], liked: Song[], playlists: Song[], searches: string[]): string[] {
  const artist = (song: Song) => (song.artist || song.title).trim();
  const sources = [
    history.filter(({ song }) => song.source === "youtube").map(({ song }) => artist(song)),
    [...liked].reverse().filter((song) => song.source === "youtube").map(artist),
    [...playlists].reverse().filter((song) => song.source === "youtube").map(artist),
    searches,
  ];
  const offset = Number(day.replaceAll("-", "")) || 0;
  const seen = new Set<string>();
  const queries: string[] = [];
  const options = sources.map((source) => {
    const values = source.map((value) => value.trim()).filter(Boolean);
    const start = values.length ? offset % values.length : 0;
    return [...values.slice(start), ...values.slice(0, start)];
  });
  const positions = options.map(() => 0);
  while (queries.length < 5) {
    let found = false;
    for (let index = 0; index < options.length && queries.length < 5; index += 1) {
      while (positions[index] < options[index].length) {
        const option = options[index][positions[index]++];
        const key = option.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        queries.push(option);
        found = true;
        break;
      }
    }
    if (!found) break;
  }
  return queries;
}

export function personalizedPlaylists(day: string, queries: string[], groups: Song[][], history: ListeningEntry[]): DailyPlaylist[] {
  if (!queries.length || queries.length !== groups.length) return [];
  const groupsWithSongs = groups.map((group) => shortSongs(group));
  const inspirations = groupsWithSongs.flatMap((songs, index) =>
    songs.length >= 20 && queries[index] ? [{ name: queries[index], songs }] : []);
  if (!inspirations.length) {
    const songs = shortSongs(groupsWithSongs.flat());
    if (songs.length < 20) return [];
    inspirations.push({ name: queries.join(" & "), songs });
  }
  const heard = new Set(history.map((entry) => entry.song.id));
  const offset = Number(day.replaceAll("-", "")) || 0;
  return Array.from({ length: 5 }, (_, index) => {
    const inspiration = inspirations[index % inspirations.length];
    const rotation = (offset + Math.floor(index / inspirations.length) * 7) % inspiration.songs.length;
    const rotated = [...inspiration.songs.slice(rotation), ...inspiration.songs.slice(0, rotation)];
    const songs = [...rotated.filter((song) => !heard.has(song.id)), ...rotated.filter((song) => heard.has(song.id))].slice(0, 20);
    return { name: `${inspiration.name} · Mix ${Math.floor(index / inspirations.length) + 1}`, songs };
  });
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
