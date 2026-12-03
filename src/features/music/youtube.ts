import type { Song } from "@/shared/types";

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
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const k = `musicplayer:${key}`;
  try {
    const hit = sessionStorage.getItem(k);
    if (hit) {
      const { t, v } = JSON.parse(hit);
      if (Date.now() - t < 30 * 60_000) return v as T;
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
  snippet: { title: string; channelTitle: string; thumbnails?: { medium?: { url: string } } };
  contentDetails?: { duration: string };
  status?: { embeddable?: boolean };
}

function toSong(v: VideoItem): Song {
  return {
    id: `yt:${v.id}`,
    source: "youtube",
    videoId: v.id,
    title: cleanTitle(v.snippet.title),
    artist: decode(v.snippet.channelTitle).replace(/\s*-\s*Topic$/i, ""),
    thumbnail: v.snippet.thumbnails?.medium?.url,
    duration: seconds(v.contentDetails?.duration ?? ""),
  };
}

const playable = (v: VideoItem) => v.status?.embeddable !== false;

export function searchSongs(q: string): Promise<Song[]> {
  return cached(`search:${q.toLowerCase()}`, async () => {
    const found = await call("/search", {
      part: "snippet", type: "video", videoCategoryId: MUSIC_CATEGORY,
      videoEmbeddable: true, maxResults: 25, q,
    });
    const ids = (found.items as { id: { videoId: string } }[]).map((i) => i.id.videoId).join(",");
    if (!ids) return [];
    const details = await call("/videos", { part: "snippet,contentDetails,status", id: ids });
    return (details.items as VideoItem[]).filter(playable).map(toSong);
  });
}

export function trendingSongs(): Promise<Song[]> {
  const region = (navigator.language.split("-")[1] || "US").toUpperCase();
  return cached(`trending:${region}`, async () => {
    const res = await call("/videos", {
      part: "snippet,contentDetails,status", chart: "mostPopular",
      videoCategoryId: MUSIC_CATEGORY, regionCode: region, maxResults: 24,
    });
    return (res.items as VideoItem[]).filter(playable).map(toSong);
  });
}

/* ------------------------------------------------------------------ *
 * YouTube IFrame Player API (audio playback)
 * The player is created off-screen and never shown: the app is audio-only.
 * ------------------------------------------------------------------ */
export interface YTPlayer {
  loadVideoById(id: string): void;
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
