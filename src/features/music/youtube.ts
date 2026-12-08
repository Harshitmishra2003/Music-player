import type { Singer, Song } from "@/shared/types";
import { localDay } from "@/features/history/day";
import { uniqueSongs } from "./dailyMix";

/* ------------------------------------------------------------------ *
 * YouTube Data API v3  (search + trending)
 * Needs VITE_YOUTUBE_API_KEY in .env — see README.
 * ------------------------------------------------------------------ */
const KEY = import.meta.env.VITE_YOUTUBE_API_KEY;
export const hasYouTubeKey = Boolean(KEY);
const API = "https://www.googleapis.com/youtube/v3";
const MUSIC_CATEGORY = "10";

async function call(path: string, params: Record<string, string | number | boolean>) {
  if (!KEY) throw new Error("Missing VITE_YOUTUBE_API_KEY");
  const url = new URL(API + path);
  Object.entries({ ...params, key: KEY }).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `YouTube API error (${res.status})`);
  }
  return res.json();
}

/** Search costs 100 quota units, so cache results for the browser session. */
const pendingRequests = new Map<string, Promise<unknown>>();
async function cached<T>(key: string, load: () => Promise<T>, maxAge = 30 * 60_000): Promise<T> {
  const k = `musicplayer:${key}`;
  try {
    const hit = sessionStorage.getItem(k);
    if (hit) {
      const { t, v } = JSON.parse(hit);
      if (Date.now() - t < maxAge) return v as T;
    }
  } catch { /* storage unavailable */ }
  const pending = pendingRequests.get(k) as Promise<T> | undefined;
  if (pending) return pending;
  const request = load().then((value) => {
    try { sessionStorage.setItem(k, JSON.stringify({ t: Date.now(), v: value })); } catch { /* ignore */ }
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
  };
}

const playable = (v: VideoItem) => v.status?.embeddable !== false;

export const MIN_SONG_SECONDS = 61;
const MAX_UPLOADED_SONG_SECONDS = 20 * 60;
const NON_SONG_TERMS = [
  "podcasts?", "episodes?", "ep\\.?\\s*\\d+", "interviews?", "reactions?", "reacts?", "reviews?",
  "tutorials?", "how to", "trailers?", "teasers?", "behind the scenes", "making of", "documentary",
  "full album", "full concert", "jukebox", "non-?stop", "compilation", "playlist", "top \\d+",
  "\\d+\\s*(?:hours?|hrs?)", "live\\s*stream(?:ing)?", "24/7", "vlog", "explained", "talk show",
  "audiobook", "#shorts", "unboxing", "commentary", "breakdown", "analysis", "story behind", "meaning",
  "talks?", "speaks", "q\\s*&\\s*a", "press conference", "lessons?", "tips", "news",
];
const NON_SONG = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${NON_SONG_TERMS.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");

const SONG_MARKERS = [
  "official\\s+(?:music\\s+|lyrics?\\s+)?(?:video|audio|visuali[sz]er)", "music\\s+video", "lyrics?(?:\\s+video)?",
  "visuali[sz]er", "(?:official\\s+)?audio(?=\\s*[)\\]])", "ft\\.?", "feat\\.?", "featuring", "prod\\.?", "remix", "cover", "acoustic",
  "unplugged", "slowed", "reverb", "sped\\s+up", "instrumental", "karaoke", "m/?v",
];
const SONG_MARKER = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${SONG_MARKERS.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
const ARTIST_TITLE = /\S\s+[-–—]\s+\S/;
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
  if (duration < MIN_SONG_SECONDS) return false;
  const combined = `${v.snippet.title} ${v.snippet.description ?? ""} ${(v.snippet.tags ?? []).join(" ")}`.toLowerCase();
  if (/(?:^|\s)#?shorts?(?:\s|$)/i.test(combined) || /#short(?:s)?\b/i.test(combined)) return false;
  if (isArtTrack(v)) return true;
  const title = decode(v.snippet.title);
  const channel = decode(v.snippet.channelTitle);
  if (duration > MAX_UPLOADED_SONG_SECONDS || NON_SONG.test(title) || /podcast/i.test(channel)) return false;
  return /vevo$/i.test(channel) || SONG_MARKER.test(title) || ARTIST_TITLE.test(title);
}

const searchable = (v: VideoItem) => playable(v) && isSong(v);

export function searchSongs(q: string): Promise<Song[]> {
  return cached(`search50-songs-v3:${q.toLowerCase()}`, async () => {
    const found = await call("/search", {
      part: "snippet", type: "video", videoCategoryId: MUSIC_CATEGORY,
      videoEmbeddable: true, maxResults: 50, q,
    });
    const ids = (found.items as { id: { videoId: string } }[]).map((i) => i.id.videoId).join(",");
    if (!ids) return [];
    const details = await call("/videos", { part: "snippet,contentDetails,status", id: ids });
    return (details.items as VideoItem[]).filter(searchable).map(toSong);
  });
}

export interface SearchPage {
  songs: Song[];
  nextPageToken?: string;
}

export function searchSongsPage(q: string, pageToken = ""): Promise<SearchPage> {
  return cached(`search-page-songs-v4:${q.toLowerCase()}:${pageToken}`, async () => {
    const found = await call("/search", {
      part: "snippet", type: "video", videoCategoryId: MUSIC_CATEGORY,
      videoEmbeddable: true, maxResults: 10, q, ...(pageToken ? { pageToken } : {}),
    });
    const ids = (found.items as { id: { videoId: string } }[]).map((item) => item.id.videoId).join(",");
    const details = ids ? await call("/videos", { part: "snippet,contentDetails,status", id: ids }) : { items: [] };
    return {
      songs: uniqueSearchSongs((details.items as VideoItem[]).filter(searchable).map(toSong)),
      nextPageToken: typeof found.nextPageToken === "string" ? found.nextPageToken : undefined,
    };
  });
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
  }, 7 * 24 * 60 * 60_000);
}

export function uniqueSearchSongs(songs: Song[]): Song[] {
  const ids = new Set<string>();
  const identities = new Set<string>();
  const normalise = (value: string) => value.normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return songs.filter((song) => {
    const artist = normalise(song.artist.replace(/\s*-\s*topic$/i, "").replace(/vevo$/i, ""));
    const title = song.title
      .replace(/\s*[[(]([^)\]]+)[)\]]/g, (match, content: string) =>
        /\b(official|lyrics?|audio|video|visuali[sz]er)\b/i.test(content) &&
        !/\b(live|acoustic|remix|cover|slowed)\b/i.test(content) ? "" : match)
      .replace(/\s*[|–—-]\s*(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?|visuali[sz]er)\b.*$/i, "")
      .trim();
    const keys = [`${artist}|${normalise(title)}`];
    const parts = title.split(/\s+[-–—]\s+/);
    if (parts.length > 1) keys.push(`${normalise(parts[0])}|${normalise(parts.slice(1).join(" "))}`);
    if (ids.has(song.id) || keys.some((key) => identities.has(key))) return false;
    ids.add(song.id);
    keys.forEach((key) => identities.add(key));
    return true;
  });
}

export function trendingSongs(): Promise<Song[]> {
  const region = (navigator.language.split("-")[1] || "US").toUpperCase();
  return cached(`trending:${region}:${localDay(new Date())}`, async () => {
    const res = await call("/videos", {
      part: "snippet,contentDetails,status", chart: "mostPopular",
      videoCategoryId: MUSIC_CATEGORY, regionCode: region, maxResults: 50,
    });
    return uniqueSongs((res.items as VideoItem[]).filter(playable).map(toSong));
  }, 24 * 60 * 60_000).then(uniqueSearchSongs);
}

const artistKey = (artist: string) => artist.normalize("NFKC").toLowerCase()
  .replace(/\s*-\s*topic$/i, "").replace(/vevo$/i, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");

export async function searchArtistSongs(artist: string): Promise<Song[]> {
  const key = artistKey(artist);
  if (!key) return [];
  const songs = await searchSongs(`${artist} songs`);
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
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT!); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return apiPromise;
}
