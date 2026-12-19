import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/features/auth";
import { useLibrary } from "@/features/library";
import { fetchWeeklyPlaySongs, getActivityStats } from "@/features/history/stats";
import { useListening } from "@/features/history";
import type { DailyMix, DailyPlaylist, WeeklyMix } from "@/features/history";
import { mixWeekStart } from "@/features/history/mixDay";
import { usePreferencesOptional } from "@/features/preferences";
import { isSongDurationAllowed } from "@/shared/duration";
import { MAX_MIX_COUNT, MAX_SONGS_PER_MIX, MIN_MIX_COUNT, MIN_SONGS_PER_MIX } from "@/shared/mixConstants";
import type { Singer, Song } from "@/shared/types";
import {
  hasYouTubeKey, isDailyQuotaExhausted, isYouTubeQuotaError, isYouTubeSearchLimitError, searchSongs, trendingSongs,
} from "./youtube";
import {
  dailyPlaylists as buildDaily, shortSongs, songKey, topPicks as buildTopPicks,
  rotation, weekendReplay as buildWeekendReplay, weeklyPlaylists as buildWeekly,
} from "./dailyMix";
import type { SongGroup } from "./dailyMix";

export const RULES_VERSION = 4;
const EMPTY_SINGERS: Singer[] = [];
const EMPTY_LANGUAGES: string[] = [];
const PREFERENCE_DEBOUNCE_MS = 3_000;
const SOFT_REFRESH_COOLDOWN_MS = 3 * 60 * 60_000;
const LABEL_ARTIST = /\b(?:t[\s-]?series|zee\s+music|saregama|sony(?:\s+music)?|tips(?:\s+official)?|universal\s+music|warner\s+music|atlantic\s+records?|motown|bmg|believe\s+music|geet\s+mp3|white\s+hill|speed\s+records?|times\s+music|eros\s+music|lahari\s+music|think\s+music|madhura\s+audio|aditya\s+music|panorama\s+music|gem\s+tunes|island\s+records?)\b/i;

export interface Mixes {
  dailyPlaylists: DailyPlaylist[];
  weeklyPlaylists: DailyPlaylist[];
  topPicks: Song[][];
  trendingSongs: Song[];
  loading: boolean;
  error: string;
  canRefresh: boolean;
  refreshMyMixes: () => boolean;
}

interface GeneratedMixes extends Omit<Mixes, "loading" | "canRefresh" | "refreshMyMixes"> {
  key: string;
}

interface MixInput {
  uid: string;
  today: string;
  currentWeek: string;
  singerNames: string[];
  languages: string[];
  singerLanguages: string[];
  manualRegion: string;
  searches: string[];
  heardArtists: string[];
  playedSongs: Song[];
  likedSongs: Song[];
  collectionCount: number;
  savedMix?: DailyMix;
  savedWeeklyMix?: WeeklyMix;
  force: boolean;
  softRefresh: boolean;
  playedSongIds: string[];
  currentSong?: Song;
  key: string;
  saveMix: (mix: DailyMix) => Promise<void>;
  saveWeeklyMix: (mix: WeeklyMix) => Promise<void>;
}

interface MixServices {
  search: typeof searchSongs;
  trending: typeof trendingSongs;
  weeklyPlays: typeof fetchWeeklyPlaySongs;
}

function mergeSoftRefresh(
  generated: DailyPlaylist[],
  saved: DailyPlaylist[],
  playedSongIds: string[],
  favouriteSingerCount: number,
  currentSong?: Song,
): DailyPlaylist[] {
  const played = new Set(playedSongIds);
  if (currentSong) played.add(currentSong.videoId ?? currentSong.id);
  const seen = new Set<string>();
  const identity = (song: Song) => [`video:${song.videoId ?? song.id}`, `name:${songKey(song)}`];
  const singerKey = (song: Song) => {
    const labelTitleArtist = LABEL_ARTIST.test(song.artist)
      ? song.title.match(/^(.+?)\s+[-–—]\s+.+$/)?.[1]
      : undefined;
    return normalise(labelTitleArtist || song.artist);
  };
  const savedKeys = new Set(saved.flatMap((playlist) => playlist.songs.flatMap(identity)));
  const isUnused = (song: Song) => identity(song).every((key) => !seen.has(key));
  const keep = (song: Song) => identity(song).forEach((key) => seen.add(key));
  const candidates = generated.flatMap((playlist) => playlist.songs)
    .filter((song) => !played.has(song.videoId ?? song.id) &&
      identity(song).every((key) => !savedKeys.has(key)));
  let candidateIndex = 0;
  const capRatio = favouriteSingerCount >= 3 ? 0.25 : 0.4;
  return saved.map((playlist) => {
    const singerCounts = new Map<string, number>();
    playlist.songs.forEach((song) => {
      const singer = singerKey(song);
      singerCounts.set(singer, (singerCounts.get(singer) ?? 0) + 1);
    });
    const cap = Math.max(1, Math.floor(playlist.songs.length * capRatio));
    const songs: Song[] = [];
    let previousSinger = "";
    playlist.songs.forEach((previous) => {
      const previousId = previous.videoId ?? previous.id;
      if (played.has(previousId) && isUnused(previous)) {
        keep(previous);
        songs.push(previous);
        previousSinger = singerKey(previous);
        return;
      }
      const previousSingerKey = singerKey(previous);
      singerCounts.set(previousSingerKey, Math.max(0, (singerCounts.get(previousSingerKey) ?? 0) - 1));
      let replacement: Song | undefined;
      while (candidateIndex < candidates.length) {
        const candidate = candidates[candidateIndex];
        const candidateSinger = singerKey(candidate);
        const alternativeAvailable = candidates.slice(candidateIndex + 1).some((other) =>
          singerKey(other) !== previousSinger &&
          (singerCounts.get(singerKey(other)) ?? 0) < cap && isUnused(other));
        candidateIndex += 1;
        if (!isUnused(candidate) || (singerCounts.get(candidateSinger) ?? 0) >= cap ||
            (candidateSinger === previousSinger && alternativeAvailable)) continue;
        replacement = candidate;
        break;
      }
      if (replacement) {
        keep(replacement);
        const singer = singerKey(replacement);
        singerCounts.set(singer, (singerCounts.get(singer) ?? 0) + 1);
        songs.push(replacement);
        previousSinger = singer;
        return;
      }
      if (isUnused(previous)) {
        keep(previous);
        singerCounts.set(previousSingerKey, (singerCounts.get(previousSingerKey) ?? 0) + 1);
        songs.push(previous);
        previousSinger = previousSingerKey;
      }
    });
    return { ...playlist, songs };
  });
}

function playlistFollowsArtistRules(playlist: DailyPlaylist, capRatio: number): boolean {
  const singerOf = (song: Song) => {
    const labelTitleArtist = LABEL_ARTIST.test(song.artist)
      ? song.title.match(/^(.+?)\s+[-–—]\s+.+$/)?.[1]
      : undefined;
    return normalise(labelTitleArtist || song.artist);
  };
  const singers = playlist.songs.map(singerOf);
  const cap = Math.max(1, Math.floor(playlist.songs.length * capRatio));
  const counts = new Map<string, number>();
  singers.forEach((singer) => counts.set(singer, (counts.get(singer) ?? 0) + 1));
  return [...counts.values()].every((count) => count <= cap) &&
    singers.every((singer, index) => index === 0 || singer !== singers[index - 1]);
}

function isValidPlaylists(value: unknown, singerCount = 3, capRatio = singerCount >= 3 ? 0.25 : 0.4): value is DailyPlaylist[] {
  return Array.isArray(value) && value.length >= MIN_MIX_COUNT && value.length <= MAX_MIX_COUNT &&
    value.every((playlist) => !!playlist && typeof playlist.name === "string" &&
      Array.isArray(playlist.songs) && playlist.songs.length >= MIN_SONGS_PER_MIX &&
      playlist.songs.length <= MAX_SONGS_PER_MIX &&
      playlist.songs.every((song: unknown) => !!song && typeof song === "object" &&
        "id" in song && typeof song.id === "string" && "title" in song && typeof song.title === "string" &&
        "artist" in song && typeof song.artist === "string" && "source" in song && song.source === "youtube" &&
        "duration" in song && typeof song.duration === "number" && isSongDurationAllowed(song.duration)) &&
      playlistFollowsArtistRules(playlist, capRatio)) &&
    uniqueSongLists(value);
}

function isValidTopPicks(value: unknown): value is Song[][] {
  return Array.isArray(value) && (value.length === 2 || value.length === 4) && value.every((list) =>
    Array.isArray(list) && list.length >= 8 && list.length <= 9 &&
    list.every((song: unknown) => !!song && typeof song === "object" &&
      "id" in song && typeof song.id === "string" && "source" in song && song.source === "youtube" &&
      "duration" in song && typeof song.duration === "number" && isSongDurationAllowed(song.duration))) &&
    uniqueSongLists(value);
}

function uniqueSongLists(playlists: Song[][] | DailyPlaylist[]): boolean {
  const ids = new Set<string>();
  const names = new Set<string>();
  return playlists.every((playlist) => {
    const songs = Array.isArray(playlist) ? playlist : playlist.songs;
    return songs.every((song) => {
      const id = song.videoId ?? song.id;
      const name = songKey(song);
      if (!id || !name || ids.has(id) || names.has(name)) return false;
      ids.add(id);
      names.add(name);
      return true;
    });
  });
}

function picksExcludeDailyMixes(daily: DailyPlaylist[], picks: Song[][]): boolean {
  const dailyIds = new Set(daily.flatMap((playlist) => playlist.songs.map((song) => song.videoId ?? song.id)));
  const dailyNames = new Set(daily.flatMap((playlist) => playlist.songs.map((song) => songKey(song))));
  return picks.every((list) => list.every((song) =>
    !dailyIds.has(song.videoId ?? song.id) && !dailyNames.has(songKey(song))));
}

function normalise(value: string): string {
  const key = value.normalize("NFKC").toLowerCase().replace(/\s*-\s*topic$/i, "").replace(/\s*vevo$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return key === "a r rahman" ? "ar rahman" : key;
}

export function preferenceSetKey(singers: string[], languages: string[]): string {
  return JSON.stringify({
    singers: singers.map(normalise).sort(),
    languages: languages.map(normalise).sort(),
  });
}

export function softRefreshThresholdMet(plays: number, searches: number): boolean {
  return plays >= 5 || searches >= 2;
}

export function isVerifiedSingerSong(song: Song, singer: string): boolean {
  const expected = normalise(singer);
  if (!expected) return false;
  const artist = normalise(song.artist);
  const title = normalise(song.title);
  const verifiedChannel = (song.artistChannelType === "topic" || song.artistChannelType === "vevo") &&
    (artist === expected || artist.includes(expected));
  return verifiedChannel || title.includes(expected);
}

function preferencesMatch(value: { singers?: string[]; languages?: string[] } | undefined, singers: string[], languages: string[]): boolean {
  if (!value || !Array.isArray(value.singers) || !value.singers.every((name) => typeof name === "string") ||
      !Array.isArray(value.languages) || !value.languages.every((language) => typeof language === "string")) return false;
  const equalSet = (left: string[], right: string[]) => {
    const sortedLeft = left.map(normalise).sort();
    const sortedRight = right.map(normalise).sort();
    return sortedLeft.length === sortedRight.length &&
      sortedLeft.every((item, index) => item === sortedRight[index]);
  };
  return equalSet(value.singers, singers) && equalSet(value.languages, languages);
}

function makeGroups(input: {
  favourites: Array<{ name: string; songs: Song[] }>;
  searches: Array<{ name: string; songs: Song[] }>;
  heard: Array<{ name: string; songs: Song[] }>;
  played: Song[];
  liked: Song[];
  weeklyTopSongs: Song[];
  discover: Song[];
  trending: Song[];
  discoveryName: string;
  languages: string[];
}): SongGroup[] {
  const unverified = input.favourites.flatMap(({ name, songs }) => songs.filter((song) => !isVerifiedSingerSong(song, name)));
  const inLanguages = (song: Song) => !song.language ||
    input.languages.some((language) => normalise(language) === normalise(song.language!));
  return [
    ...input.favourites.map(({ name, songs }) => ({
      tier: "Favourite" as const, name, singer: name,
      songs: shortSongs(songs.filter((song) => isVerifiedSingerSong(song, name) && inLanguages(song))),
    })),
    ...input.searches.map(({ name, songs }) => ({
      tier: "Searched" as const, name, singer: "", songs: shortSongs(songs.filter(inLanguages)),
    })),
    ...input.heard.filter(({ name }) => !LABEL_ARTIST.test(name))
      .map(({ name, songs }) => ({ tier: "Learned" as const, name, singer: name, songs: shortSongs(songs.filter(inLanguages)) })),
    {
      tier: "Heard", name: "Weekly Top Songs", singer: "",
      songs: shortSongs(input.weeklyTopSongs.filter(inLanguages)),
    },
    { tier: "Heard", name: "On repeat", singer: "", songs: shortSongs([...input.liked, ...input.played].filter(inLanguages)) },
    { tier: "Discover", name: input.discoveryName, singer: "", songs: shortSongs([...input.discover, ...unverified].filter(inLanguages)) },
    { tier: "Trending", name: "Trending for you", singer: "", songs: shortSongs(input.trending.filter(inLanguages)) },
  ];
}

const inFlight = new Map<string, Promise<GeneratedMixes>>();

export function generateMixes(input: MixInput, services: MixServices = {
  search: searchSongs, trending: trendingSongs, weeklyPlays: fetchWeeklyPlaySongs,
}): Promise<GeneratedMixes> {
  const existing = inFlight.get(input.key);
  if (existing) return existing;
  const pending = generateMixesOnce(input, services).finally(() => {
    if (inFlight.get(input.key) === pending) inFlight.delete(input.key);
  });
  inFlight.set(input.key, pending);
  return pending;
}

async function generateMixesOnce(input: MixInput, services: MixServices): Promise<GeneratedMixes> {
  const {
    uid, today, currentWeek, singerNames, languages, singerLanguages, manualRegion,
    savedMix, savedWeeklyMix, force, softRefresh, playedSongIds, currentSong, key,
  } = input;
  const dailyMatches = savedMix?.day === today && savedMix.rulesVersion === RULES_VERSION &&
    preferencesMatch(savedMix, singerNames, languages) &&
    isValidPlaylists(savedMix.playlists, singerNames.length) && isValidTopPicks(savedMix.topPicks) &&
    picksExcludeDailyMixes(savedMix.playlists, savedMix.topPicks);
  const weeklyPreferencesMatch = savedWeeklyMix?.weekStart === currentWeek &&
    savedWeeklyMix.rulesVersion === RULES_VERSION &&
    preferencesMatch(savedWeeklyMix, singerNames, languages) && isValidPlaylists(savedWeeklyMix.playlists, 3, 0.2);
  const friday = new Date(`${today}T12:00:00`).getDay() === 5;
  const hasWeekendReplay = savedWeeklyMix?.playlists.some((playlist) => playlist.name === "Weekend Replay") ?? false;
  const weeklyMatches = weeklyPreferencesMatch && (!friday || hasWeekendReplay);

  if (!force && !softRefresh && dailyMatches && weeklyMatches) {
    return {
      key, dailyPlaylists: savedMix.playlists!, topPicks: savedMix.topPicks!,
      weeklyPlaylists: savedWeeklyMix.playlists, trendingSongs: savedMix.trendingSongs ?? [], error: "",
    };
  }
  if (!force && !softRefresh && dailyMatches && weeklyPreferencesMatch && friday && !hasWeekendReplay) {
    let weeklyTopSongs: Song[] = [];
    try {
      weeklyTopSongs = await services.weeklyPlays(uid, today);
    } catch (error) {
      console.warn("Could not load weekly listening counts for Weekend Replay:", error);
    }
    const savedDaily = savedMix.playlists!;
    const dailySongs = savedDaily.map((playlist) => playlist.songs);
    const replayGroups: SongGroup[] = [
      { tier: "Heard", name: "Weekly Top Songs", singer: "", songs: weeklyTopSongs },
      { tier: "Discover", name: "Your daily mixes", singer: "", songs: savedDaily.flatMap((playlist) => playlist.songs) },
      { tier: "Searched", name: "Top picks", singer: "", songs: savedMix.topPicks!.flat() },
      { tier: "Trending", name: "Trending", singer: "", songs: savedMix.trendingSongs ?? [] },
    ];
    const replay = buildWeekendReplay(
      currentWeek, replayGroups, dailySongs, savedWeeklyMix.playlists.flatMap((list) => list.songs),
    );
    const weeklyPlaylists = replay ? [...savedWeeklyMix.playlists, replay] : savedWeeklyMix.playlists;
    if (replay && uid) await input.saveWeeklyMix({ ...savedWeeklyMix, playlists: weeklyPlaylists });
    return {
      key, dailyPlaylists: savedMix.playlists!, topPicks: savedMix.topPicks!,
      trendingSongs: savedMix.trendingSongs ?? [], weeklyPlaylists, error: "",
    };
  }

  const budget = { uid: uid || "guest", day: today, limit: 5 };
  const discoveredFromSearch: Song[] = [];
  let weeklyTopSongs: Song[] = [];
  if (!weeklyMatches && uid) {
    try {
      weeklyTopSongs = await services.weeklyPlays(uid, today);
    } catch (error) {
      console.warn("Could not load weekly listening counts:", error);
    }
  }
  const favourites: Array<{ name: string; songs: Song[] }> = [];
  const searched: Array<{ name: string; songs: Song[] }> = [];
  const heard: Array<{ name: string; songs: Song[] }> = [];
  const searchNames = input.searches;
  const favouriteOffset = singerNames.length ? rotation(today, singerNames.length) : 0;
  const rotatedSingers = singerNames.length
    ? [...singerNames.slice(favouriteOffset), ...singerNames.slice(0, favouriteOffset)].slice(0, 2)
    : [];
  const tasks: Array<{ kind: "favourite" | "search" | "heard" | "discover"; name: string; language: string }> = [];
  rotatedSingers.forEach((name, index) => tasks.push({
    kind: "favourite", name, language: languages[index % Math.max(languages.length, 1)] ?? "",
  }));
  if (searchNames.length) {
    const searchIndex = rotation(`${today}-search`, searchNames.length);
    tasks.push({
      kind: "search", name: searchNames[searchIndex],
      language: languages[tasks.length % Math.max(languages.length, 1)] ?? "",
    });
  }
  if (input.heardArtists[0] && !LABEL_ARTIST.test(input.heardArtists[0])) {
    tasks.push({ kind: "heard", name: input.heardArtists[0], language: languages[tasks.length % Math.max(languages.length, 1)] ?? "" });
  }
  const remaining = Math.max(0, 5 - tasks.length);
  for (let index = 0; index < remaining; index += 1) {
    const language = languages[(tasks.length + index) % Math.max(languages.length, 1)] ?? "";
    tasks.push({ kind: "discover", name: language ? `${language} new songs` : "new songs", language });
  }

  const quotaAlreadyExhausted = !softRefresh && isDailyQuotaExhausted(budget);
  let quotaError = quotaAlreadyExhausted;
  let searchLimitReached = false;
  for (const task of tasks.slice(0, 5)) {
    const query = task.kind === "favourite" || task.kind === "heard" ? `${task.name} songs` : task.name;
    const cacheOnly = softRefresh || quotaError || searchLimitReached;
    try {
      const songs = await services.search(
        query, task.language, budget, task.kind === "favourite" ? 7 * 24 * 60 * 60_000 : undefined, cacheOnly,
      );
      if (task.kind === "favourite") favourites.push({ name: task.name, songs });
      else if (task.kind === "search") searched.push({ name: task.name, songs });
      else if (task.kind === "heard") heard.push({ name: task.name, songs });
      else {
        discoveredFromSearch.push(...songs);
      }
    } catch (error) {
      if (isYouTubeQuotaError(error)) {
        quotaError = true;
        continue;
      }
      if (isYouTubeSearchLimitError(error)) {
        searchLimitReached = true;
        continue;
      }
      console.warn(`Could not load recommendation query "${query}":`, error);
    }
  }

  let trending: Song[] = [];
  try {
    trending = await services.trending(manualRegion, languages, singerLanguages, softRefresh || quotaError);
  } catch (error) {
    if (isYouTubeQuotaError(error)) quotaError = true;
    else console.warn("Could not load trending recommendations:", error);
  }
  const discover = discoveredFromSearch.splice(0);
  const groups = makeGroups({
    favourites, searches: searched, heard, played: input.playedSongs, liked: input.likedSongs,
    weeklyTopSongs, discover, trending,
    discoveryName: `Fresh in ${languages[0] ?? "your languages"}`, languages,
  });
  const rebuiltDaily = dailyMatches && !force && !softRefresh ? savedMix.playlists! :
    buildDaily(today, groups, input.collectionCount);
  const generatedDaily = softRefresh && savedMix?.playlists
    ? mergeSoftRefresh(rebuiltDaily, savedMix.playlists, playedSongIds, singerNames.length, currentSong)
    : rebuiltDaily;
  const hasGeneratedMixes = softRefresh ? rebuiltDaily.length >= MIN_MIX_COUNT :
    generatedDaily.length >= MIN_MIX_COUNT;
  const dailyPlaylists = generatedDaily.length ? generatedDaily :
    savedMix?.playlists && isValidPlaylists(savedMix.playlists, singerNames.length) ? savedMix.playlists : [];
  const rebuiltPicks = dailyMatches && !force && !softRefresh ? savedMix.topPicks! :
    buildTopPicks(today, groups, dailyPlaylists.flatMap((playlist) => playlist.songs));
  const topPicks = rebuiltPicks.length ? rebuiltPicks :
    savedMix?.topPicks && isValidTopPicks(savedMix.topPicks) &&
      picksExcludeDailyMixes(dailyPlaylists, savedMix.topPicks) ? savedMix.topPicks : [];
  const builtWeekly = weeklyMatches ? savedWeeklyMix.playlists :
    buildWeekly(currentWeek, groups, dailyPlaylists.map(({ songs }) => songs));
  const weeklyPlaylists = builtWeekly.length ? builtWeekly :
    savedWeeklyMix?.playlists && isValidPlaylists(savedWeeklyMix.playlists, 3, 0.2) ? savedWeeklyMix.playlists : [];

  if (uid && hasGeneratedMixes && dailyPlaylists.length >= MIN_MIX_COUNT) {
    await input.saveMix({
      day: today, songs: dailyPlaylists[0].songs, basedOn: singerNames, playlists: dailyPlaylists,
      topPicks, trendingSongs: trending, rulesVersion: RULES_VERSION, singers: singerNames, languages,
      ...(force || softRefresh ? { force: true } : {}),
    });
  }
  if (uid && !weeklyMatches && builtWeekly.length >= MIN_MIX_COUNT) {
    await input.saveWeeklyMix({
      weekStart: currentWeek, playlists: weeklyPlaylists, rulesVersion: RULES_VERSION, singers: singerNames, languages,
    });
  }

  return {
    key, dailyPlaylists, weeklyPlaylists, topPicks, trendingSongs: trending.length
      ? trending : savedMix?.trendingSongs ?? [],
    error: quotaError
      ? "YouTube API quota is exhausted. Showing saved or cached mixes."
      : searchLimitReached ? "Daily playlist search limit reached. Showing saved or cached mixes." : "",
  };
}

function refreshKey(uid: string, day: string): string {
  let hash = 2166136261;
  for (const char of `${uid}:${day}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `musicplayer:mix-refresh:${(hash >>> 0).toString(16)}`;
}

export function useMixes(today: string, currentSong?: Song): Mixes {
  const { user } = useAuth();
  const { liked, playlists, libraryLoaded, libraryError } = useLibrary();
  const {
    history, mixes, weeklyMixes, taste, mixesLoaded, weeklyMixesLoaded, tasteLoaded,
    searches: savedSearches, searchesLoaded, saveMix, saveWeeklyMix, error: listeningError,
    activityPlayCount, activitySearchCount, activityPlayedSongIds,
  } = useListening();
  const preferenceValue = usePreferencesOptional();
  const preferences = preferenceValue?.preferences;
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [softRefreshRevision, setSoftRefreshRevision] = useState(0);
  const [manualRefreshDay, setManualRefreshDay] = useState("");
  const softRefreshDay = useRef("");
  const [state, setState] = useState<GeneratedMixes>({
    key: "", dailyPlaylists: [], weeklyPlaylists: [], topPicks: [], trendingSongs: [], error: "",
  });
  const currentWeek = mixWeekStart(new Date(`${today}T12:00:00`));
  const singers = preferences?.singers ?? EMPTY_SINGERS;
  const languages = preferences?.languages ?? EMPTY_LANGUAGES;
  const singerNames = useMemo(() => singers.map((singer) => singer.name.trim()).filter(Boolean), [singers]);
  const singerLanguages = useMemo(() => singers.map((singer) => singer.language).filter(Boolean), [singers]);
  const preferenceKey = preferenceSetKey(singerNames, languages);
  const [debouncedPreferenceKey, setDebouncedPreferenceKey] = useState(preferenceKey);
  const uid = user?.uid ?? "";
  const collectionCount = (liked?.songs.length ?? 0) +
    playlists.reduce((total, playlist) => total + playlist.songs.length, 0) + history.length;
  const currentSavedMix = mixes.find((mix) => mix.day === today);
  const currentSavedWeeklyMix = weeklyMixes.find((mix) => mix.weekStart === currentWeek);
  const requestKey = JSON.stringify({
    uid, today, currentWeek, preferenceKey: debouncedPreferenceKey, refreshRevision, softRefreshRevision,
  });
  const ready = (!user || preferenceValue?.loaded !== false) &&
    (!user || (mixesLoaded && weeklyMixesLoaded && tasteLoaded && searchesLoaded && libraryLoaded || !!listeningError || !!libraryError));
  const latest = useRef({
    history, currentSavedMix, currentSavedWeeklyMix, savedSearches, collectionCount,
    singerNames, languages, singerLanguages, manualRegion: preferences?.region ?? "", taste,
    likedSongs: liked?.songs ?? [], saveMix, saveWeeklyMix, currentSong, activityPlayedSongIds,
  });
  useEffect(() => {
    latest.current = {
      history, currentSavedMix, currentSavedWeeklyMix, savedSearches, collectionCount,
      singerNames, languages, singerLanguages, manualRegion: preferences?.region ?? "", taste,
      likedSongs: liked?.songs ?? [], saveMix, saveWeeklyMix, currentSong, activityPlayedSongIds,
    };
  }, [history, currentSavedMix, currentSavedWeeklyMix, savedSearches, collectionCount, singerNames, languages,
    singerLanguages, preferences?.region, taste, liked?.songs, saveMix, saveWeeklyMix, currentSong, activityPlayedSongIds]);
  const refreshStorageKey = refreshKey(uid, today);
  let canRefresh = true;
  try { canRefresh = !uid || localStorage.getItem(refreshStorageKey) !== "1"; } catch (error) {
    console.warn("Could not read mix refresh state:", error);
  }
  const refreshMyMixes = () => {
    if (!uid || !canRefresh) return false;
    try {
      localStorage.setItem(refreshStorageKey, "1");
    } catch (error) {
      console.warn("Could not save mix refresh state:", error);
      return false;
    }
    setRefreshRevision((revision) => revision + 1);
    setManualRefreshDay(today);
    return true;
  };

  useEffect(() => {
    if (debouncedPreferenceKey === preferenceKey) return;
    const timer = window.setTimeout(() => setDebouncedPreferenceKey(preferenceKey), PREFERENCE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [preferenceKey, debouncedPreferenceKey]);

  useEffect(() => {
    if (!uid || !softRefreshThresholdMet(activityPlayCount, activitySearchCount)) return;
    const key = `musicplayer:mix-soft-refresh:${refreshKey(uid, today).split(":").pop()}`;
    try {
      const lastRefresh = Number(localStorage.getItem(key) ?? 0);
      if (lastRefresh && Date.now() - lastRefresh < SOFT_REFRESH_COOLDOWN_MS) return;
      localStorage.setItem(key, String(Date.now()));
      softRefreshDay.current = today;
      const timer = window.setTimeout(() => setSoftRefreshRevision((revision) => revision + 1), 0);
      return () => window.clearTimeout(timer);
    } catch (error) {
      console.warn("Could not save soft-refresh state:", error);
    }
  }, [uid, today, activityPlayCount, activitySearchCount]);

  useEffect(() => {
    if (!hasYouTubeKey || !ready || !debouncedPreferenceKey || debouncedPreferenceKey !== preferenceKey) return;
    const snapshot = latest.current;
    const activity = getActivityStats(uid);
    const learnedSearches = Object.entries(snapshot.taste.searches).sort((left, right) => right[1] - left[1])
      .map(([query]) => query).slice(0, 3);
    const searches = activity.topSearches.length ? activity.topSearches :
      learnedSearches.length ? learnedSearches : snapshot.savedSearches.slice(0, 3);
    const learned = Object.entries(snapshot.taste.artists).sort((left, right) => right[1] - left[1])
      .map(([name]) => name).filter((name) => !LABEL_ARTIST.test(name)).slice(0, 3);
    const playedSongs = activity.heardSongIds.flatMap((id) => {
      const entry = snapshot.history.find((item) => item.song.id === id);
      return entry ? [entry.song] : [];
    });
    const playedSongIds = [
      ...snapshot.history.map((entry) => entry.song.videoId ?? entry.song.id),
      ...snapshot.activityPlayedSongIds,
    ];
    const input: MixInput = {
      uid, today, currentWeek, singerNames: snapshot.singerNames, languages: snapshot.languages,
      singerLanguages: snapshot.singerLanguages, manualRegion: snapshot.manualRegion,
      searches, heardArtists: learned.length ? learned : activity.topHeardArtists.filter((name) => !LABEL_ARTIST.test(name)),
      playedSongs, likedSongs: snapshot.likedSongs, collectionCount: snapshot.collectionCount,
      savedMix: snapshot.currentSavedMix, savedWeeklyMix: snapshot.currentSavedWeeklyMix,
      force: manualRefreshDay === today, softRefresh: softRefreshDay.current === today,
      playedSongIds, currentSong: snapshot.currentSong,
      key: requestKey, saveMix: snapshot.saveMix, saveWeeklyMix: snapshot.saveWeeklyMix,
    };
    let active = true;
    generateMixes(input).then((result) => {
      if (active) setState(result);
    }).catch((error: unknown) => {
      console.error("Could not build playlists:", error);
      if (active) setState({
        key: requestKey, dailyPlaylists: snapshot.currentSavedMix?.playlists ?? [],
        weeklyPlaylists: snapshot.currentSavedWeeklyMix?.playlists ?? [],
        topPicks: snapshot.currentSavedMix?.topPicks ?? [],
        trendingSongs: snapshot.currentSavedMix?.trendingSongs ?? [],
        error: error instanceof Error ? error.message : "Couldn't generate playlists.",
      });
    });
    return () => { active = false; };
  }, [
    uid, today, currentWeek, ready, requestKey, preferenceKey, debouncedPreferenceKey,
    refreshRevision, softRefreshRevision, manualRefreshDay, softRefreshDay,
  ]);

  return {
    dailyPlaylists: state.dailyPlaylists,
    weeklyPlaylists: state.weeklyPlaylists,
    topPicks: state.topPicks,
    trendingSongs: state.trendingSongs,
    loading: hasYouTubeKey && (!ready || state.key !== requestKey),
    error: state.key === requestKey ? state.error : "",
    canRefresh,
    refreshMyMixes,
  };
}

export { songKey };
