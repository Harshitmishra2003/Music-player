import type { Singer, Song } from "@/shared/types";
import { mixDay } from "@/features/history/mixDay";
import { songKey, uniqueSongs } from "./dailyMix";
import { isSongDurationAllowed, MIN_SONG_DURATION_SECONDS } from "@/shared/duration";
import { CURATED_SINGERS } from "@/features/preferences/singers";

/* ------------------------------------------------------------------ *
 * YouTube Data API v3  (search + trending)
 * Needs VITE_YOUTUBE_API_KEY in .env — see README.
 * ------------------------------------------------------------------ */
const KEY = import.meta.env.VITE_YOUTUBE_API_KEY;
export const hasYouTubeKey = Boolean(KEY);
const API = "https://www.googleapis.com/youtube/v3";
const MUSIC_CATEGORY = "10";
const YOUTUBE_CACHE_PREFIX = "musicplayer:yt:v2:";
const DAY_MS = 24 * 60 * 60_000;

export interface SearchBudget {
  uid: string;
  day: string;
  limit?: number;
}

export class YouTubeQuotaError extends Error {
  constructor(message = "YouTube API quota is exhausted for today.") {
    super(message);
    this.name = "YouTubeQuotaError";
  }
}

export class YouTubeSearchLimitError extends Error {
  constructor(message = "Daily playlist search limit reached.") {
    super(message);
    this.name = "YouTubeSearchLimitError";
  }
}

function hashKey(value: string): string {
  let first = 2166136261;
  let second = 0x9e3779b9;
  for (const character of value) {
    const code = character.codePointAt(0)!;
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 2246822519);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

function budgetKey(budget: SearchBudget, kind: "count" | "exhausted"): string {
  const prefix = kind === "exhausted" ? "musicplayer:yt-api-exhausted:v2" : "musicplayer:yt-count";
  return `${prefix}:${hashKey(budget.uid)}:${budget.day}`;
}

function cleanExpiredCache(now = Date.now()): void {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith("musicplayer:")) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const entry: unknown = JSON.parse(raw);
      if (!entry || typeof entry !== "object" || !("t" in entry) || !("ttl" in entry)) continue;
      const cachedAt = entry.t;
      const ttl = entry.ttl;
      if (typeof cachedAt === "number" && typeof ttl === "number" && now - cachedAt >= ttl) {
        localStorage.removeItem(key);
      }
    }
  } catch (error) {
    console.warn("Could not prune YouTube cache:", error);
  }
}

cleanExpiredCache();

export function isYouTubeQuotaError(error: unknown): boolean {
  return error instanceof YouTubeQuotaError ||
    (error instanceof Error && /quotaExceeded|dailyLimitExceeded|quota.*exhaust/i.test(error.message));
}

export function isYouTubeSearchLimitError(error: unknown): boolean {
  return error instanceof YouTubeSearchLimitError;
}

function quotaExceededKey(budget: SearchBudget): boolean {
  try {
    return localStorage.getItem(budgetKey(budget, "exhausted")) === "1";
  } catch (error) {
    console.warn("Could not read YouTube quota state:", error);
    return false;
  }
}

export function isDailyQuotaExhausted(budget: SearchBudget): boolean {
  return quotaExceededKey(budget);
}

function consumeSearchBudget(budget?: SearchBudget): void {
  if (!budget) return;
  const max = budget.limit ?? 5;
  try {
    const exhaustedKey = budgetKey(budget, "exhausted");
    if (localStorage.getItem(exhaustedKey) === "1") throw new YouTubeQuotaError();
    const key = budgetKey(budget, "count");
    const count = Number(localStorage.getItem(key) ?? "0");
    if (count >= max) throw new YouTubeSearchLimitError();
    localStorage.setItem(key, String(count + 1));
  } catch (error) {
    if (error instanceof YouTubeQuotaError || error instanceof YouTubeSearchLimitError) throw error;
    console.warn("Could not update YouTube search budget:", error);
  }
}

function markQuotaExhausted(budget?: SearchBudget): void {
  if (!budget) return;
  try {
    localStorage.setItem(budgetKey(budget, "exhausted"), "1");
  } catch (error) {
    console.warn("Could not save YouTube quota state:", error);
  }
}

async function call(path: string, params: Record<string, string | number | boolean>) {
  if (!KEY) throw new Error("Missing VITE_YOUTUBE_API_KEY");
  const url = new URL(API + path);
  Object.entries({ ...params, key: KEY }).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? "";
    if (/quotaExceeded|dailyLimitExceeded/i.test(String(reason))) {
      throw new YouTubeQuotaError(body?.error?.message);
    }
    throw new Error(body?.error?.message ?? `YouTube API error (${res.status})`);
  }
  return res.json();
}

const pendingRequests = new Map<string, Promise<unknown>>();
async function cached<T>(key: string, load: () => Promise<T>, maxAge = DAY_MS, cacheOnly = false): Promise<T> {
  const k = `${YOUTUBE_CACHE_PREFIX}${hashKey(key)}`;
  try {
    const hit = localStorage.getItem(k);
    if (hit) {
      const { t, ttl, v } = JSON.parse(hit);
      if (Date.now() - t < (typeof ttl === "number" ? ttl : maxAge)) return v as T;
    }
  } catch (error) {
    console.warn("Could not read YouTube cache:", error);
  }
  if (cacheOnly) return [] as T;
  const pending = pendingRequests.get(k) as Promise<T> | undefined;
  if (pending) return pending;
  const request = load().then((value) => {
    try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), ttl: maxAge, v: value })); } catch (error) {
      console.warn("Could not save YouTube cache:", error);
    }
    return value;
  }).finally(() => pendingRequests.delete(k));
  pendingRequests.set(k, request);
  return request;
}

const decode = (s: string) => {
  const t = document.createElement("textarea");
  t.innerHTML = s;
  return t.value;
};

const cleanTitle = (s: string) =>
  decode(s).replace(/\s*[([](official[^)\]]*|lyrics?[^)\]]*|audio[^)\]]*|video[^)\]]*)[)\]]/gi, "").trim();

const seconds = (iso: string) => {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso ?? "");
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
};

interface VideoItem {
  id: string;
  snippet: {
    title: string; channelTitle: string; description?: string; categoryId?: string; liveBroadcastContent?: string;
    publishedAt?: string; tags?: string[];
    thumbnails?: { medium?: { url: string } };
  };
  contentDetails?: { duration: string };
  status?: { embeddable?: boolean };
}

function toSong(v: VideoItem): Song {
  const rawDescription = v.snippet.description ?? "";
  const meaningful = rawDescription
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[#]\S+/g, "")
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-•]\s*)?/, "").trim())
    .find((line) => line && !/Provided to YouTube|Auto-generated|^\d{1,2}:\d{2}/i.test(line)) ?? "";
  const year = v.snippet.publishedAt ? new Date(v.snippet.publishedAt).getFullYear() : undefined;
  const description = (meaningful || `${decode(v.snippet.channelTitle).replace(/\s*-\s*Topic$/i, "")}${year ? ` · ${year}` : ""}`)
    .replace(/\s+/g, " ")
    .slice(0, 140);
  return {
    id: `yt:${v.id}`,
    source: "youtube",
    videoId: v.id,
    title: cleanTitle(v.snippet.title),
    artist: decode(v.snippet.channelTitle).replace(/\s*-\s*Topic$/i, ""),
    thumbnail: v.snippet.thumbnails?.medium?.url,
    duration: seconds(v.contentDetails?.duration ?? ""),
    description,
    kind: "song",
    artistChannelType: /\s-\sTopic$/i.test(v.snippet.channelTitle)
      ? "topic"
      : /vevo$/i.test(v.snippet.channelTitle) ? "vevo" : "other",
  };
}

const playable = (v: VideoItem) => v.status?.embeddable !== false;

export const MIN_SONG_SECONDS = MIN_SONG_DURATION_SECONDS;
const NON_SONG_TERMS = [
  "podcasts?", "episodes?", "ep\\.?\\s*\\d+", "interviews?", "reactions?", "reacts?", "reviews?",
  "tutorials?", "how to", "trailers?", "teasers?", "behind the scenes", "making of", "documentary",
  "full album", "full concert", "jukebox", "non-?stop", "compilation", "playlist", "top \\d+",
  "\\d+\\s*(?:hours?|hrs?)", "live\\s*stream(?:ing)?", "24/7", "vlog", "explained", "talk show",
  "audiobook", "#shorts", "unboxing", "commentary", "breakdown", "analysis", "story behind",
  "speaks", "q\\s*&\\s*a", "press conference",
];
const NON_SONG = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${NON_SONG_TERMS.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
const TALK_TERMS = /\b(?:meaning|talks?|tips|news|lessons?)\b/i;
const NON_SONG_CONTEXT = /\b(?:podcasts?|interviews?|episodes?|ep\.?\s*\d+)\b/i;

const SONG_MARKERS = [
  "official\\s+(?:music\\s+|lyrics?\\s+)?(?:video|audio|visuali[sz]er)", "music\\s+video", "lyrics?(?:\\s+video)?",
  "visuali[sz]er", "(?:official\\s+)?audio(?=\\s*[)\\]])", "ft\\.?", "feat\\.?", "featuring", "prod\\.?", "remix", "acoustic",
  "unplugged", "slowed", "reverb", "sped\\s+up", "instrumental", "karaoke", "m/?v",
];
const SONG_MARKER = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${SONG_MARKERS.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
const ARTIST_TITLE = /\S\s+[-–—]\s+\S/;
const normalizeArtist = (value: string) => value.normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
const CURATED_ARTIST_NAMES = new Set(CURATED_SINGERS.map((singer) => normalizeArtist(singer.name)));
// YouTube Music art tracks always carry this auto-generated description and come from "Artist - Topic" channels.
const isArtTrack = (v: VideoItem) =>
  /\s-\sTopic$/i.test(v.snippet.channelTitle) ||
  /^Provided to YouTube by\b|Auto-generated by YouTube\.?\s*$/im.test(v.snippet.description ?? "");

/**
 * Keeps only videos with positive evidence of being a song. Music-category talk, podcasts,
 * compilations and livestreams are rejected, and an unlabelled upload is not assumed to be a song.
 */
function isSong(v: VideoItem): boolean {
  if (v.snippet.categoryId && v.snippet.categoryId !== MUSIC_CATEGORY) return false;
  if (v.snippet.liveBroadcastContent && v.snippet.liveBroadcastContent !== "none") return false;
  const duration = seconds(v.contentDetails?.duration ?? "");
  if (!isSongDurationAllowed(duration)) return false;
  const combined = `${v.snippet.title} ${v.snippet.description ?? ""} ${(v.snippet.tags ?? []).join(" ")}`.toLowerCase();
  if (/(?:^|\s)#?shorts?(?:\s|$)/i.test(combined) || /#short(?:s)?\b/i.test(combined)) return false;
  const title = decode(v.snippet.title);
  const channel = decode(v.snippet.channelTitle);
  if (NON_SONG.test(title) || TALK_TERMS.test(combined) && NON_SONG_CONTEXT.test(combined) || /podcast/i.test(channel)) return false;
  if (isArtTrack(v)) return true;
  if (/vevo$/i.test(channel) || SONG_MARKER.test(title)) return true;
  if (!ARTIST_TITLE.test(title)) return false;
  const titleArtist = title.split(/\s+[-–—]\s+/)[0].trim();
  const normalizedChannel = normalizeArtist(channel.replace(/\s*-\s*Topic$/i, "").replace(/vevo$/i, ""));
  return normalizedChannel === normalizeArtist(titleArtist) || CURATED_ARTIST_NAMES.has(normalizedChannel);
}

const searchable = (v: VideoItem) => playable(v) && isSong(v);

export function searchSongs(
  q: string,
  relevanceLanguage = "",
  budget?: SearchBudget,
  ttl = DAY_MS,
  cacheOnly = false,
): Promise<Song[]> {
  return cached(`search50-songs-v5:${relevanceLanguage}:${q.toLowerCase()}`, async () => {
    consumeSearchBudget(budget);
    try {
      const found = await call("/search", {
        part: "snippet", type: "video", videoCategoryId: MUSIC_CATEGORY,
        videoEmbeddable: true, maxResults: 50, q,
        ...(relevanceLanguage ? { relevanceLanguage } : {}),
      });
      const ids = (found.items as { id: { videoId: string } }[]).map((i) => i.id.videoId).join(",");
      if (!ids) return [];
      const details = await call("/videos", { part: "snippet,contentDetails,status", id: ids });
      return (details.items as VideoItem[]).filter(searchable).map(toSong);
    } catch (error) {
      if (isYouTubeQuotaError(error)) markQuotaExhausted(budget);
      throw error;
    }
  }, ttl, cacheOnly);
}

export interface SearchPage {
  songs: Song[];
  nextPageToken?: string;
}

export function searchSongsPage(q: string, pageToken = ""): Promise<SearchPage> {
  return cached(`search-page-songs-v5:${q.toLowerCase()}:${pageToken}`, async () => {
    const found = await call("/search", {
      part: "snippet", type: "video", videoCategoryId: MUSIC_CATEGORY,
      videoEmbeddable: true, maxResults: 10, q, ...(pageToken ? { pageToken } : {}),
    });
    const ids = (found.items as { id: { videoId: string } }[]).map((item) => item.id.videoId).join(",");
    const details = ids ? await call("/videos", { part: "snippet,contentDetails,status", id: ids }) : { items: [] };
    return {
      songs: rankSearchSongs(uniqueSearchSongs((details.items as VideoItem[]).filter(searchable).map(toSong)), q),
      nextPageToken: typeof found.nextPageToken === "string" ? found.nextPageToken : undefined,
    };
  }, DAY_MS);
}

/** Channel search for singers missing from the catalogue (100 quota units, cached for a week). */
export function searchSingers(q: string, language = ""): Promise<Singer[]> {
  return cached(`singers-v1:${language}:${q.toLowerCase()}`, async () => {
    const found = await call("/search", {
      part: "snippet", type: "channel", maxResults: 5, q: `${q} singer`,
      ...(language ? { relevanceLanguage: language } : {}),
    });
    return (found.items as { id: { channelId: string }; snippet: { channelTitle: string; title: string; thumbnails?: { medium?: { url: string }; default?: { url: string } } } }[])
      .map((item) => ({
        id: `yt-channel:${item.id.channelId}`,
        name: decode(item.snippet.title || item.snippet.channelTitle).replace(/\s*-\s*Topic$/i, ""),
        language: language || "en",
        channelId: item.id.channelId,
        thumbnail: item.snippet.thumbnails?.medium?.url ?? item.snippet.thumbnails?.default?.url,
      }));
  }, 7 * DAY_MS);
}

export function uniqueSearchSongs(songs: Song[]): Song[] {
  const ids = new Set<string>();
  const identities = new Set<string>();
  return songs.filter((song) => {
    const identity = songKey(song);
    if (ids.has(song.id) || !identity || identities.has(identity)) return false;
    ids.add(song.id);
    identities.add(identity);
    return true;
  });
}

export function rankSearchSongs(songs: Song[], query: string): Song[] {
  const tokens = query.normalize("NFKC").toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter((token) => token.length > 1);
  return songs.map((song, index) => {
    const title = song.title.normalize("NFKC").toLowerCase();
    const artist = song.artist.normalize("NFKC").toLowerCase();
    const score = tokens.reduce((total, token) =>
      total + (title.includes(token) ? 2 : 0) + (artist.includes(token) ? 1 : 0), 0);
    return { song, index, score };
  }).sort((left, right) => right.score - left.score || left.index - right.index).map(({ song }) => song);
}

const languageRegions: Record<string, string> = {
  hi: "IN", ta: "IN", te: "IN", ml: "IN", kn: "IN", pa: "IN", bn: "IN", mr: "IN", gu: "IN",
  es: "ES", ja: "JP", ko: "KR", pt: "BR", fr: "FR", de: "DE", zh: "TW", id: "ID", th: "TH",
};

export function deriveTrendingRegion(
  languages: string[],
  singerLanguages: string[] = [],
  manualRegion = "",
  locale = typeof navigator === "undefined" ? "" : navigator.language,
): string {
  const preferred = [...languages, ...singerLanguages]
    .map((language) => languageRegions[language.toLowerCase()])
    .find(Boolean);
  if (preferred) return preferred;
  if (manualRegion) return manualRegion.toUpperCase();
  const localeRegion = locale.split("-")[1];
  return localeRegion && !["en", "hi"].includes(locale.toLowerCase()) ? localeRegion.toUpperCase() : "";
}

export function trendingSongs(
  regionOverride = "",
  languages: string[] = [],
  singerLanguages: string[] = [],
  cacheOnly = false,
): Promise<Song[]> {
  const region = (regionOverride || deriveTrendingRegion(languages, singerLanguages)).toUpperCase();
  return cached(`trending:${region}:${mixDay(new Date())}`, async () => {
    const res = await call("/videos", {
      part: "snippet,contentDetails,status", chart: "mostPopular",
      videoCategoryId: MUSIC_CATEGORY, ...(region ? { regionCode: region } : {}), maxResults: 50,
    });
    return uniqueSongs((res.items as VideoItem[])
      .filter(searchable)
      .map(toSong));
  }, DAY_MS, cacheOnly).then((songs) =>
    uniqueSearchSongs(songs.filter((song) => isSongDurationAllowed(song.duration))));
}

const artistKey = (artist: string) => artist.normalize("NFKC").toLowerCase()
  .replace(/\s*-\s*topic$/i, "").replace(/vevo$/i, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");

export async function searchArtistSongs(artist: string): Promise<Song[]> {
  const key = artistKey(artist);
  if (!key) return [];
  const songs = await searchSongs(`${artist} songs`, "", undefined, 7 * DAY_MS);
  return uniqueSearchSongs(songs.filter((song) => artistKey(song.artist) === key));
}

export function appendRelatedSongs(queue: Song[], related: Song[]): Song[] {
  const distinctQueue = uniqueSearchSongs(queue);
  return [...queue, ...uniqueSearchSongs([...distinctQueue, ...related]).slice(distinctQueue.length)];
}

/* ------------------------------------------------------------------ *
 * YouTube IFrame Player API (audio playback)
 * The player is created off-screen and never shown: the app is audio-only.
 * ------------------------------------------------------------------ */
export interface YTPlayer {
  loadVideoById(id: string | { videoId: string; suggestedQuality?: string }): void;
  setPlaybackQuality?(quality: string): void;
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
}

export interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      width?: string; height?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
const YOUTUBE_API_LOAD_TIMEOUT_MS = 15_000;

export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    let settled = false;
    let script: HTMLScriptElement | null = null;
    const previousCallback = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      fail(new Error("Timed out loading YouTube's player API."));
    }, YOUTUBE_API_LOAD_TIMEOUT_MS);
    const cleanup = () => {
      window.clearTimeout(timeout);
      if (script) script.onerror = null;
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (window.onYouTubeIframeAPIReady === onReady) {
        window.onYouTubeIframeAPIReady = previousCallback;
      }
      script?.remove();
      apiPromise = null;
      reject(error);
    };
    const onReady = () => {
      if (settled) return;
      try {
        previousCallback?.();
      } catch (error) {
        console.warn("A previous YouTube API callback failed:", error);
      }
      if (!window.YT?.Player) {
        fail(new Error("YouTube's player API loaded without a player."));
        return;
      }
      settled = true;
      cleanup();
      resolve(window.YT);
    };

    window.onYouTubeIframeAPIReady = onReady;
    script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => fail(new Error("Could not reach YouTube's player service. Check your connection or network restrictions."));
    try {
      document.head.appendChild(script);
    } catch (error) {
      fail(error instanceof Error ? error : new Error("Could not load YouTube's player API."));
    }
  });
  return apiPromise;
}
