import type { Song } from "@/shared/types";
import { collection, getDocs } from "firebase/firestore";
import { db } from "@/services/firebase";
import { mixDay } from "./mixDay";
import { CURATED_SINGERS } from "@/features/preferences/singers";

interface CountedSong {
  count: number;
  artist: string;
  title: string;
  artistChannelType?: Song["artistChannelType"];
}

interface CountedSearch {
  count: number;
  query: string;
}

interface DayStats {
  plays: Record<string, CountedSong>;
  searches: Record<string, CountedSearch>;
}

interface StoredStats {
  days: Record<string, DayStats>;
}

export interface ActivityStats {
  topSearches: string[];
  topHeardArtists: string[];
  heardSongIds: string[];
  collectionListenCount: number;
}

export interface DailyPlayRecord {
  videoId: string;
  title: string;
  artist: string;
  duration?: number;
  count: number;
}

export const ACTIVITY_STATS_EVENT = "musicplayer:activity-stats-updated";
const KEEP_DAYS = 15;
const STORAGE_PREFIX = "musicplayer:activity-stats:v1:";

function normalise(value: string): string {
  const key = value.normalize("NFKC").toLowerCase().replace(/\s*-\s*topic$/i, "").replace(/\s*vevo$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return key === "a r rahman" ? "ar rahman" : key;
}

const LABEL_ARTIST = /\b(?:t[\s-]?series|zee\s+music|saregama|sony(?:\s+music)?|tips(?:\s+official)?|universal\s+music|warner\s+music|atlantic\s+records?|motown|bmg|believe\s+music|geet\s+mp3|white\s+hill|speed\s+records?|times\s+music|eros\s+music|lahari\s+music|think\s+music|madhura\s+audio|aditya\s+music|panorama\s+music|gem\s+tunes|island\s+records?)\b/i;
const CATALOGUE_ARTISTS = new Set(CURATED_SINGERS.map((singer) => normalise(singer.name)));

function learnableArtist(play: CountedSong): string {
  if (LABEL_ARTIST.test(play.artist)) {
    const titleArtist = play.title.match(/^(.+?)\s+[-–—]\s+.+$/)?.[1]?.trim() ?? "";
    return titleArtist && !LABEL_ARTIST.test(titleArtist) ? titleArtist : "";
  }
  const artist = play.artist.replace(/\s*-\s*topic$/i, "").replace(/\s*vevo$/i, "").trim();
  if (play.artistChannelType === "topic" || play.artistChannelType === "vevo" ||
      CATALOGUE_ARTISTS.has(normalise(artist))) return artist;
  const titleArtist = play.title.match(/^(.+?)\s+[-–—]\s+.+$/)?.[1]?.trim() ?? "";
  return normalise(titleArtist) === normalise(artist) ? artist : "";
}

function emptyDay(): DayStats {
  return { plays: {}, searches: {} };
}

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(uid)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isCountedSong(value: unknown): value is CountedSong {
  return isRecord(value) && typeof value.count === "number" && Number.isFinite(value.count) &&
    typeof value.artist === "string" && typeof value.title === "string";
}

function isCountedSearch(value: unknown): value is CountedSearch {
  return isRecord(value) && typeof value.count === "number" && Number.isFinite(value.count) &&
    typeof value.query === "string";
}

function validStats(value: unknown): value is StoredStats {
  if (!isRecord(value) || !isRecord(value.days)) return false;
  return Object.values(value.days).every((day) => {
    if (!isRecord(day) || !isRecord(day.plays) || !isRecord(day.searches)) return false;
    return Object.values(day.plays).every(isCountedSong) && Object.values(day.searches).every(isCountedSearch);
  });
}

function readStats(uid: string): StoredStats {
  if (typeof localStorage === "undefined") return { days: {} };
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return { days: {} };
    const value: unknown = JSON.parse(raw);
    if (!validStats(value)) throw new Error("Invalid local activity stats.");
    return value;
  } catch (error) {
    console.warn("Could not read local activity stats:", error);
    return { days: {} };
  }
}

function recentDays(now: Date): string[] {
  return Array.from({ length: KEEP_DAYS }, (_, index) => {
    const date = new Date(now);
    date.setDate(date.getDate() - index);
    return mixDay(date);
  });
}

function writeStats(uid: string, value: StoredStats, now: Date): void {
  const keep = new Set(recentDays(now));
  value.days = Object.fromEntries(Object.entries(value.days).filter(([day]) => keep.has(day)));
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(value));
  } catch (error) {
    console.warn("Could not save local activity stats:", error);
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ACTIVITY_STATS_EVENT));
}

export function recordPlayCount(uid: string, song: Song, now = new Date()): void {
  if (!uid || song.source !== "youtube") return;
  const stats = readStats(uid);
  const day = stats.days[mixDay(now)] ?? emptyDay();
  const key = song.id;
  const previous = day.plays[key];
  day.plays[key] = {
    count: (previous?.count ?? 0) + 1, artist: song.artist, title: song.title,
    artistChannelType: song.artistChannelType,
  };
  stats.days[mixDay(now)] = day;
  writeStats(uid, stats, now);
}

export function recordSearchCount(uid: string, query: string, now = new Date()): void {
  const text = query.trim();
  if (!uid || !text) return;
  const stats = readStats(uid);
  const dayKey = mixDay(now);
  const day = stats.days[dayKey] ?? emptyDay();
  const key = normalise(text);
  const previous = day.searches[key];
  day.searches[key] = { count: (previous?.count ?? 0) + 1, query: previous?.query ?? text };
  stats.days[dayKey] = day;
  writeStats(uid, stats, now);
}

export function clearActivityStats(uid: string): void {
  if (!uid || typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(storageKey(uid));
  } catch (error) {
    console.warn("Could not clear local activity stats:", error);
    throw error;
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ACTIVITY_STATS_EVENT));
}

export function rankWeeklyPlaySongs(
  records: Array<{ day: string; songs: Record<string, DailyPlayRecord> }>,
  throughDay: string,
): Song[] {
  const recent = new Set(Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${throughDay}T12:00:00`);
    date.setDate(date.getDate() - index);
    return mixDay(date);
  }));
  const totals = new Map<string, DailyPlayRecord>();
  for (const record of records) {
    if (!recent.has(record.day)) continue;
    for (const song of Object.values(record.songs)) {
      const current = totals.get(song.videoId);
      totals.set(song.videoId, { ...song, count: (current?.count ?? 0) + song.count });
    }
  }
  return [...totals.values()].sort((left, right) => right.count - left.count)
    .map((song) => ({
      id: `yt:${song.videoId}`, videoId: song.videoId, title: song.title,
      artist: song.artist, source: "youtube" as const, duration: song.duration,
    }));
}

export async function fetchWeeklyPlaySongs(uid: string, throughDay: string): Promise<Song[]> {
  if (!uid) return [];
  const snapshot = await getDocs(collection(db, "users", uid, "stats"));
  const records = snapshot.docs.flatMap((item) => {
    const data = item.data();
    if (!data.songs || typeof data.songs !== "object") return [];
    const songs: Record<string, DailyPlayRecord> = {};
    for (const [key, value] of Object.entries(data.songs)) {
      if (!value || typeof value !== "object") continue;
      const song = value as Partial<DailyPlayRecord>;
      if (typeof song.videoId !== "string" || typeof song.title !== "string" ||
          typeof song.artist !== "string" || typeof song.count !== "number") continue;
      songs[key] = song as DailyPlayRecord;
    }
    return [{ day: item.id, songs }];
  });
  return rankWeeklyPlaySongs(records, throughDay);
}

export function getActivityStats(uid: string, now = new Date()): ActivityStats {
  if (!uid) return { topSearches: [], topHeardArtists: [], heardSongIds: [], collectionListenCount: 0 };
  const stats = readStats(uid);
  const days = recentDays(now).map((day) => stats.days[day]).filter((day): day is DayStats => !!day);
  const searches = new Map<string, CountedSearch>();
  const artists = new Map<string, { count: number; artist: string }>();
  const songs = new Map<string, number>();
  let collectionListenCount = 0;
  for (const day of days) {
    for (const [key, search] of Object.entries(day.searches)) {
      const current = searches.get(key);
      searches.set(key, { query: current?.query ?? search.query, count: (current?.count ?? 0) + search.count });
    }

    for (const [id, play] of Object.entries(day.plays)) {
      collectionListenCount += play.count;
      songs.set(id, (songs.get(id) ?? 0) + play.count);
      const artistName = learnableArtist(play);
      const key = normalise(artistName);
      if (key) {
        const current = artists.get(key);
        artists.set(key, { artist: current?.artist ?? artistName, count: (current?.count ?? 0) + play.count });
      }
    }
  }
  return {
    topSearches: [...searches.values()].sort((a, b) => b.count - a.count).map(({ query }) => query).slice(0, 3),
    topHeardArtists: [...artists.values()].sort((a, b) => b.count - a.count).map(({ artist }) => artist).slice(0, 3),
    heardSongIds: [...songs].sort((a, b) => b[1] - a[1]).map(([id]) => id),
    collectionListenCount,
  };
}
