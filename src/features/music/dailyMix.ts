import type { DailyPlaylist } from "@/features/history";
import { mixWeekStart } from "@/features/history/mixDay";
import type { Song } from "@/shared/types";
import { isSongDurationAllowed } from "@/shared/duration";
import {
  BASE_MIX_COUNT,
  COLLECTION_SONGS_PER_MIX,
  MAX_COLLECTION_SONGS,
  MAX_MIX_COUNT,
  MAX_SONGS_PER_MIX,
  MIN_COLLECTION_SONGS,
  MIN_MIX_COUNT,
  MIN_SONGS_PER_MIX,
  MIXES_PER_COLLECTION_STEP,
} from "@/shared/mixConstants";

export type MixTier = "Favourite" | "Learned" | "Searched" | "Heard" | "Discover" | "Trending";

export interface SongGroup {
  tier: MixTier;
  name: string;
  singer: string;
  songs: Song[];
}

const TIER_ORDER: MixTier[] = ["Favourite", "Searched", "Learned", "Heard", "Discover", "Trending"];
const LABEL_CHANNEL = /(?:records?|music|entertainment|official|vevo|topic|t[\s-]?series|sony|zee|saregama)/i;
const GENERIC_QUERY = /^(?:(?:songs?|music|hits?|top|best|playlist|hindi|english|telugu|tamil|malayalam|kannada|punjabi|bengali|marathi|gujarati|lofi|remix|slowed|pop|rock|jazz|trending|chill|workout|party|romantic|sad|devotional|meditation|focus|sleep|relaxing|instrumental|dance|bollywood|kpop|rap|bhakti|50|100)\s*)+$/i;

function normalise(value: string): string {
  const key = value.normalize("NFKC").toLowerCase().replace(/\s*-\s*topic$/i, "").replace(/\s*vevo$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return key === "a r rahman" ? "ar rahman" : key;
}

function removeArtist(title: string, artist: string): string {
  const name = artist.trim();
  if (!name) return title;
  const escaped = name.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[.\\s]*");
  return title.replace(new RegExp(`\\b(?:sung\\s+by|performed\\s+by|by)\\s+${escaped}\\b|(^|\\s)${escaped}(?=\\s|$|[-–—|])`, "ig"), " ");
}

export function songKey(song: Song, singer = song.artist): string {
  let title = song.title.normalize("NFKC").toLowerCase();
  title = title
    .replace(/\([^)]*\b(?:from|film|movie)\b[^)]*\)/gi, " ")
    .replace(/\[[^\]]*\b(?:from|film|movie)\b[^\]]*\]/gi, " ")
    .replace(/\([^)]*\b(?:official|lyrics?|audio|video|visuali[sz]er|lofi|slowed|remix|reverb)\b[^)]*\)/gi, " ")
    .replace(/\[[^\]]*\b(?:official|lyrics?|audio|video|visuali[sz]er|lofi|slowed|remix|reverb)\b[^\]]*\]/gi, " ")
    .replace(/\b(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?|visuali[sz]er)\b/gi, " ")
    .replace(/\b(?:lo\s*fi|slowed|remix|reverb|sped\s*up|official|lyrics?)\b/gi, " ")
    .replace(/\b(?:t[\s-]?series|sony\s+music|zee\s+music|saregama|tips\s+official|vevo)\b/gi, " ");
  title = title.split(/\s+[|]\s+/)[0];
  title = removeArtist(title, singer);
  if (normalise(song.artist) !== normalise(singer)) title = removeArtist(title, song.artist);
  title = title.replace(/^[^|–—-]{2,60}\s+[-–—]\s+/, " ");
  title = title.replace(/\s*[-–—]\s*$/, " ");
  return title.replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function songId(song: Song): string {
  return song.videoId || song.id;
}

function keys(song: Song, singer: string): string[] {
  return [`video:${songId(song)}`, `name:${songKey(song, singer)}`];
}

export function rotation(seed: string, length: number): number {
  if (!length) return 0;
  let hash = 2166136261;
  for (const character of seed) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  }
  return (hash >>> 0) % length;
}

export function uniqueSongs(songs: Song[]): Song[] {
  const used = new Set<string>();
  return songs.filter((song) => {
    const identity = keys(song, song.artist);
    if (identity.some((key) => key.endsWith(":") || used.has(key))) return false;
    identity.forEach((key) => used.add(key));
    return true;
  });
}

export function shortSongs(songs: Song[]): Song[] {
  const used = new Set<string>();
  return songs.filter((song) => {
    if (song.source !== "youtube" || !isSongDurationAllowed(song.duration)) return false;
    const identity = keys(song, song.artist);
    if (identity.some((key) => key.endsWith(":") || used.has(key))) return false;
    identity.forEach((key) => used.add(key));
    return true;
  });
}

export function longSongsLast(songs: Song[]): Song[] {
  return songs.filter((song) => song.source === "local" || isSongDurationAllowed(song.duration));
}

export function mixCount(collectionCount: number): number {
  const savedSongs = Math.min(MAX_COLLECTION_SONGS, Math.max(MIN_COLLECTION_SONGS, collectionCount));
  return Math.max(MIN_MIX_COUNT, Math.min(
    MAX_MIX_COUNT,
    BASE_MIX_COUNT + Math.floor(savedSongs / COLLECTION_SONGS_PER_MIX) * MIXES_PER_COLLECTION_STEP,
  ));
}

function orderedGroups(groups: SongGroup[], tiers: MixTier[]): SongGroup[] {
  return tiers.flatMap((tier) => groups.filter((group) => group.tier === tier));
}

interface SelectionOptions {
  capRatio?: number;
  quotas?: Array<{ tiers: MixTier[]; count: number }>;
}

function selectSongs(
  count: number,
  groups: SongGroup[],
  day: string,
  used: Set<string>,
  tiers = TIER_ORDER,
  options: SelectionOptions = {},
): Song[] {
  const maxPerSinger = Math.max(1, Math.floor(count * (options.capRatio ?? 0.2)));
  const selected: Song[] = [];
  const singerCounts = new Map<string, number>();
  let previousSinger = "";
  const preferredGroups = orderedGroups(groups, tiers).map((group) => ({
    ...group,
    singerKey: normalise(group.singer),
    songs: [...group.songs],
    position: rotation(day, group.songs.length),
  }));
  const singerOf = (group: SongGroup, song: Song) => group.singer
    ? normalise(group.singer)
    : group.tier === "Searched" && LABEL_CHANNEL.test(song.artist) && !GENERIC_QUERY.test(group.name)
      ? normalise(group.name.replace(/\s+songs?$/i, ""))
      : LABEL_CHANNEL.test(song.artist) && !GENERIC_QUERY.test(song.title)
        ? normalise(song.title.match(/^(.+?)\s+[-–—]\s+.+$/)?.[1] ?? song.artist)
      : normalise(song.artist);
  const alternativeAvailable = (singer: string) => preferredGroups.some((group) =>
    group.songs.some((song) => {
      const candidateSinger = singerOf(group, song);
      return candidateSinger !== singer && (singerCounts.get(candidateSinger) ?? 0) < maxPerSinger &&
        !keys(song, candidateSinger).some((key) => key.endsWith(":") || used.has(key));
    }));
  const takeFromTier = (tierOrder: MixTier[], target: number) => {
    const targetCount = selected.length + target;
    while (selected.length < targetCount) {
      let advanced = false;
      for (const tier of tierOrder) {
        for (const group of preferredGroups) {
          if (group.tier !== tier) continue;
          for (let scanned = 0; scanned < group.songs.length; scanned += 1) {
            const song = group.songs[(group.position + scanned) % group.songs.length];
            const singer = singerOf(group, song);
            const identity = keys(song, singer);
            if (!isSongDurationAllowed(song.duration) ||
                identity.some((key) => key.endsWith(":") || used.has(key)) ||
                (singerCounts.get(singer) ?? 0) >= maxPerSinger ||
                (singer === previousSinger && alternativeAvailable(singer))) continue;
            group.position = (group.position + scanned + 1) % group.songs.length;
            selected.push(song);
            identity.forEach((key) => used.add(key));
            singerCounts.set(singer, (singerCounts.get(singer) ?? 0) + 1);
            previousSinger = singer;
            advanced = true;
            break;
          }
          if (selected.length >= targetCount) break;
        }
        if (selected.length >= targetCount) break;
      }
      if (!advanced) break;
    }
  };
  if (options.quotas) {
    for (const quota of options.quotas) {
      takeFromTier(quota.tiers.filter((tier) => tiers.includes(tier)), Math.min(quota.count, count - selected.length));
    }
    if (selected.length < count) takeFromTier(tiers, count - selected.length);
  } else {
    takeFromTier(tiers, count);
  }
  return selected;
}

export function dailyPlaylists(day: string, groups: SongGroup[], collectionCount: number, chosenSingerCount?: number): DailyPlaylist[] {
  const used = new Set<string>();
  const playlists: DailyPlaylist[] = [];
  const count = mixCount(collectionCount);
  const singers = [...new Set(groups.filter(({ tier }) => tier === "Favourite").map(({ singer }) => normalise(singer)).filter(Boolean))];
  const singerCount = chosenSingerCount ?? singers.length;
  const capRatio = singerCount >= 3 ? 0.25 : 0.4;
  const favouriteNames = groups.filter(({ tier }) => tier === "Favourite").map(({ name }) => name);
  const searchName = groups.find(({ tier }) => tier === "Searched")?.name;
  const discoveryName = groups.find(({ tier }) => tier === "Discover")?.name;
  const language = discoveryName?.replace(/^Fresh in\s+/i, "") || "your languages";
  for (let index = 0; index < count; index += 1) {
    const songs = selectSongs(MAX_SONGS_PER_MIX, groups, `${day}-${index}`, used, TIER_ORDER, {
      capRatio,
      quotas: [
        { tiers: ["Favourite"], count: 8 },
        { tiers: ["Searched", "Learned"], count: 4 },
        { tiers: ["Discover"], count: 5 },
        { tiers: ["Heard"], count: 3 },
      ],
    });
    if (songs.length < MIN_SONGS_PER_MIX) continue;
    if (songs.length < 12 && playlists.length) {
      const previous = playlists[playlists.length - 1];
      previous.songs.push(...songs.slice(0, MAX_SONGS_PER_MIX - previous.songs.length));
      continue;
    }
    const name = index === 0 && favouriteNames[0] ? `${favouriteNames[0]} Mix`
      : index === 1 && favouriteNames[1] ? `${favouriteNames[1]} Mix`
        : index === 2 && searchName ? `Because you searched ${searchName}`
          : index === 3 ? "On repeat" : `Fresh in ${language}`;
    playlists.push({ name, songs });
  }
  return playlists;
}

export function mergePlaylists(name: string, seed: string, playlists: DailyPlaylist[]): DailyPlaylist | null {
  const groups: SongGroup[] = playlists.map((playlist, index) => ({
    tier: "Discover",
    name: `${name}-${index}`,
    singer: "",
    songs: playlist.songs,
  }));
  const songs = selectSongs(MAX_SONGS_PER_MIX, groups, seed, new Set(), ["Discover"]);
  return songs.length >= MIN_SONGS_PER_MIX ? { name, songs } : null;
}

export function weeklyPlaylists(week: string, groups: SongGroup[], dailyMixes: Song[][] = []): DailyPlaylist[] {
  const dailyKeys = new Set(dailyMixes.flatMap((list) => list.flatMap((song) => keys(song, song.artist))));
  const used = new Set<string>();
  const definitions: Array<{ name: string; tiers: MixTier[] }> = [
    { name: "Weekly Top Songs", tiers: ["Heard", ...TIER_ORDER.filter((tier) => tier !== "Heard")] },
    { name: "Your Singers This Week", tiers: ["Favourite", ...TIER_ORDER.filter((tier) => tier !== "Favourite")] },
    { name: "Weekly Discoveries", tiers: ["Discover", "Learned", "Searched"] },
  ];
  return definitions.flatMap(({ name, tiers }, index) => {
    const strictUsed = new Set([...used, ...dailyKeys]);
    const songs = selectSongs(MAX_SONGS_PER_MIX, groups, `${week}-${index}`, strictUsed, tiers);
    if (songs.length < MAX_SONGS_PER_MIX) {
      const fallbackUsed = new Set([...used, ...songs.flatMap((song) => keys(song, song.artist))]);
      const dailyGroups = groups.map((group) => ({
        ...group,
        songs: group.songs.filter((song) => keys(song, group.singer || song.artist).some((key) => dailyKeys.has(key))),
      }));
      const fallback = selectSongs(Math.min(MAX_SONGS_PER_MIX - songs.length, Math.floor(MAX_SONGS_PER_MIX * 0.2)),
        dailyGroups, `${week}-${index}-overlap`, fallbackUsed, tiers);
      songs.push(...fallback);
    }
    songs.forEach((song) => keys(song, song.artist).forEach((key) => used.add(key)));
    return songs.length >= MIN_SONGS_PER_MIX ? [{ name, songs }] : [];
  });
}

export function weekendReplay(
  week: string,
  groups: SongGroup[],
  dailyMixes: Song[][] = [],
  reservedSongs: Song[] = [],
): DailyPlaylist | null {
  const dailyKeys = new Set(dailyMixes.flatMap((list) => list.flatMap((song) => keys(song, song.artist))));
  const reservedKeys = reservedSongs.flatMap((song) => keys(song, song.artist));
  const used = new Set([...dailyKeys, ...reservedKeys]);
  const tiers: MixTier[] = ["Heard", "Favourite", "Learned", "Searched", "Discover", "Trending"];
  const songs = selectSongs(MAX_SONGS_PER_MIX, groups, `${week}-weekend-replay`, used, tiers);
  if (songs.length < MAX_SONGS_PER_MIX) {
    const dailyGroups = groups.map((group) => ({
      ...group,
      songs: group.songs.filter((song) => keys(song, group.singer || song.artist).some((key) => dailyKeys.has(key))),
    }));
    const overlap = selectSongs(Math.min(MAX_SONGS_PER_MIX - songs.length, 4), dailyGroups,
      `${week}-weekend-replay-overlap`, used, tiers);
    songs.push(...overlap);
  }
  return songs.length >= MIN_SONGS_PER_MIX ? { name: "Weekend Replay", songs } : null;
}

export function topPicks(day: string, groups: SongGroup[], dailyMixes: Song[] | Song[][] = []): Song[][] {
  const excludedSongs = Array.isArray(dailyMixes[0]) ? (dailyMixes as Song[][]).flat() : dailyMixes as Song[];
  const used = new Set(excludedSongs.flatMap((song) => {
    const source = groups.find((group) => group.songs.some((candidate) => songId(candidate) === songId(song)));
    const singer = source?.singer || (source?.tier === "Searched" && LABEL_CHANNEL.test(song.artist) && !GENERIC_QUERY.test(source.name)
      ? source.name : song.artist);
    return keys(song, singer);
  }));
  const lists: Song[][] = [];
  const hasFavourites = groups.some(({ tier }) => tier === "Favourite");
  const definitions = hasFavourites
    ? [
      ["Favourite", "Discover"], ["Searched", "Learned", "Heard", "Discover"],
      ["Discover"], ["Trending"],
    ] as MixTier[][]
    : [["Discover"], ["Trending"]] as MixTier[][];
  for (let index = 0; index < definitions.length; index += 1) {
    let songs = selectSongs(Math.min(9, MAX_SONGS_PER_MIX / 2), groups, `${day}-top-${index}`, used, definitions[index]);
    if (songs.length < 8) songs = selectSongs(8, groups, `${day}-top-fallback-${index}`, used, TIER_ORDER);
    if (songs.length >= 8) lists.push(songs);
  }
  return lists;
}

export function weekStart(day: string | Date): string {
  const date = day instanceof Date ? day : new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return typeof day === "string" ? day : mixWeekStart(new Date());
  return mixWeekStart(date);
}
