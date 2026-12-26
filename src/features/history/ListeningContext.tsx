import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  collection, doc, getDocs, increment, limit, onSnapshot, orderBy, query, runTransaction,
  setDoc, startAfter, Timestamp, writeBatch,
} from "firebase/firestore";
import type { FirestoreError } from "firebase/firestore";
import { useAuth } from "@/features/auth";
import { db } from "@/services/firebase";
import { useToast } from "@/shared/Toast";
import type { Song } from "@/shared/types";
import { isSongDurationAllowed } from "@/shared/duration";
import { localDay } from "./day";
import { useMixDay } from "./mixDay";
import { cleanupOldMusicData } from "./cleanup";
import { listeningErrorMessage } from "./listeningError";
import { clearActivityStats, getActivityStats, recordPlayCount, recordSearchCount } from "./stats";
import { mixDay } from "./mixDay";
import { songKey } from "@/features/music/dailyMix";
import { cleanSongTitle } from "@/shared/songTitle";
import {
  emptyTaste, migrateActivityStatsToTaste, recordTasteEvent,
} from "@/features/music/taste";
import type { TasteProfile } from "@/features/music/taste";
import {
  MAX_MIX_COUNT,
  MAX_SONGS_PER_MIX,
  MIN_MIX_COUNT,
  MIN_SONGS_PER_MIX,
  DAILY_MIX_HISTORY_DAYS,
  WEEKLY_MIX_HISTORY_COUNT,
} from "@/shared/mixConstants";

export interface ListeningEntry {
  id: string;
  day: string;
  playedAt: number;
  song: Song;
  expiresAt?: Timestamp;
}

export interface DailyMix {
  day: string;
  songs: Song[];
  basedOn: string[];
  playlists?: DailyPlaylist[];
  topPicks?: Song[][];
  trendingSongs?: Song[];
  force?: boolean;
  rulesVersion?: number;
  singers?: string[];
  languages?: string[];
}

export interface DailyPlaylist {
  name: string;
  songs: Song[];
}

export interface WeeklyMix {
  weekStart: string;
  playlists: DailyPlaylist[];
  rulesVersion: number;
  singers: string[];
  languages: string[];
}

interface ListeningData {
  uid: string;
  history: ListeningEntry[];
  mixes: DailyMix[];
  weeklyMixes: WeeklyMix[];
  taste: TasteProfile;
  searches: string[];
  historyLoaded: boolean;
  mixesLoaded: boolean;
  weeklyMixesLoaded: boolean;
  tasteLoaded: boolean;
  searchesLoaded: boolean;
  historySynced: boolean;
  mixesSynced: boolean;
  searchesSynced: boolean;
  error: string;
}

interface ActivityCounts {
  uid: string;
  day: string;
  plays: number;
  searches: number;
  playedSongIds: string[];
}

interface ListeningValue extends ListeningData {
  activityPlayCount: number;
  activitySearchCount: number;
  activityPlayedSongIds: string[];
  recordListen: (song: Song, sourceId?: string) => Promise<void>;
  recordSearch: (query: string) => Promise<void>;
  saveMix: (mix: DailyMix) => Promise<void>;
  saveWeeklyMix: (mix: WeeklyMix) => Promise<WeeklyMix>;
  retryListening: () => void;
}

const emptyData = (uid: string): ListeningData => ({
  uid, history: [], mixes: [], weeklyMixes: [], searches: [], historyLoaded: false, mixesLoaded: false,
  weeklyMixesLoaded: false, taste: emptyTaste(), tasteLoaded: false, searchesLoaded: false,
  historySynced: false, mixesSynced: false, searchesSynced: false, error: "",
});

function statsFieldKey(value: string): string {
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return (hash >>> 0).toString(16);
}

async function writeDailyPlayCount(uid: string, song: Song, playedAt: number): Promise<void> {
  const videoId = song.videoId ?? song.id;
  const day = mixDay(new Date(playedAt));
  const artistKey = statsFieldKey(song.artist.normalize("NFKC").toLowerCase());
  const songKey = statsFieldKey(videoId);
  await setDoc(doc(db, "users", uid, "stats", day), {
    songs: {
      [songKey]: { videoId, title: song.title, artist: song.artist, duration: song.duration, count: increment(1) },
    },
    artists: { [artistKey]: increment(1) },
    updatedAt: playedAt,
  }, { merge: true });
}

async function pruneListeningHistory(uid: string): Promise<void> {
  const history = collection(db, "users", uid, "listeningHistory");
  const newest = await getDocs(query(history, orderBy("playedAt", "desc"), limit(31)));
  if (newest.docs.length <= 30) return;
  const cursor = newest.docs[29];
  const older = await getDocs(query(history, orderBy("playedAt", "desc"), startAfter(cursor)));
  if (older.empty) return;
  if (older.docs.length > 500) throw new Error("Listening history exceeds Firestore's 500-write batch limit.");
  const batch = writeBatch(db);
  older.docs.forEach((entry) => batch.delete(entry.ref));
  await batch.commit();
}

function isYouTubeSong(value: unknown): value is Song {
  if (!value || typeof value !== "object") return false;
  const song = value as Partial<Song>;
  return song.source === "youtube" && typeof song.id === "string" &&
    typeof song.title === "string" && typeof song.artist === "string" &&
    typeof song.videoId === "string" && !!song.videoId;
}

function storedSong(song: Song): Song {
  return {
    id: song.id, title: cleanSongTitle(song.title), artist: song.artist, source: "youtube",
    ...(song.videoId ? { videoId: song.videoId } : {}),
    ...(song.thumbnail ? { thumbnail: song.thumbnail } : {}),
    ...(song.duration !== undefined ? { duration: song.duration } : {}),
    ...(song.description ? { description: song.description } : {}),
    ...(song.language ? { language: song.language } : {}),
    ...(song.kind ? { kind: song.kind } : {}),
  };
}

function storedMixSong(song: Song): Pick<Song, "videoId" | "title" | "artist" | "duration" | "thumbnail"> {
  return {
    videoId: song.videoId ?? song.id.replace(/^yt:/, ""),
    title: cleanSongTitle(song.title),
    artist: song.artist,
    ...(song.thumbnail ? { thumbnail: song.thumbnail } : {}),
    ...(song.duration !== undefined ? { duration: song.duration } : {}),
  };
}

function readStoredSong(value: unknown): Song | null {
  if (!value || typeof value !== "object") return null;
  const song = value as Partial<Song> & { videoId?: unknown };
  const videoId = typeof song.videoId === "string" ? song.videoId :
    typeof song.id === "string" ? song.id.replace(/^yt:/, "") : "";
  if (!videoId || typeof song.title !== "string" || typeof song.artist !== "string") return null;
  const duration = typeof song.duration === "number" ? song.duration : undefined;
  if (!isSongDurationAllowed(duration)) return null;
  return {
    id: `yt:${videoId}`, videoId, source: "youtube", title: cleanSongTitle(song.title), artist: song.artist,
    ...(typeof song.thumbnail === "string" ? { thumbnail: song.thumbnail } : {}),
    duration,
  };
}

function readStoredSongList(value: unknown): Song[] | null {
  if (!Array.isArray(value)) return null;
  const songs = value.map(readStoredSong);
  return songs.some((song) => song === null) ? null : songs as Song[];
}

function readStoredSongLists(value: unknown): Song[][] | null {
  if (!Array.isArray(value)) return null;
  const lists = value.map((item) =>
    Array.isArray(item) ? readStoredSongList(item) :
      item && typeof item === "object" ? readStoredSongList(item.songs) : null,
  );
  return lists.some((list) => list === null) ? null : lists as Song[][];
}

function readStoredPlaylists(value: unknown): DailyPlaylist[] | null {
  if (!Array.isArray(value)) return null;
  const playlists: DailyPlaylist[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || typeof item.name !== "string" || !Array.isArray(item.songs)) return null;
    const songs = readStoredSongList(item.songs);
    if (!songs) return null;
    playlists.push({ name: item.name, songs });
  }
  return playlists;
}

function isDailyPlaylist(value: unknown): value is DailyPlaylist {
  if (!value || typeof value !== "object") return false;
  const playlist = value as Partial<DailyPlaylist>;
  return typeof playlist.name === "string" && !!playlist.name.trim() &&
    Array.isArray(playlist.songs) && playlist.songs.length >= MIN_SONGS_PER_MIX &&
    playlist.songs.length <= MAX_SONGS_PER_MIX &&
    playlist.songs.every((song) => isYouTubeSong(song) && isSongDurationAllowed(song.duration)) &&
    new Set(playlist.songs.map((song) => song.videoId || song.id)).size === playlist.songs.length;
}

function isDailyPlaylistCollection(value: unknown): value is DailyPlaylist[] {
  return Array.isArray(value) && value.length >= MIN_MIX_COUNT &&
    value.length <= MAX_MIX_COUNT && value.every(isDailyPlaylist) && (() => {
      const ids = new Set<string>();
      const names = new Set<string>();
      return value.every((playlist) => playlist.songs.every((song) => {
        const id = song.videoId || song.id;
        const name = songKey(song);
        if (!id || !name || ids.has(id) || names.has(name)) return false;
        ids.add(id);
        names.add(name);
        return true;
      }));
    })();
}

function readStoredWeeklyMix(weekStart: string, value: Record<string, unknown>): WeeklyMix | null {
  const playlists = readStoredPlaylists(value.playlists);
  if (!playlists || !isDailyPlaylistCollection(playlists) ||
      !Array.isArray(value.singers) || !value.singers.every((name: unknown) => typeof name === "string") ||
      !Array.isArray(value.languages) || !value.languages.every((language: unknown) => typeof language === "string") ||
      typeof value.rulesVersion !== "number") return null;
  return { weekStart, playlists, singers: value.singers, languages: value.languages, rulesVersion: value.rulesVersion };
}

function sameSet(left: unknown, right: unknown): boolean {
  if (!Array.isArray(left) || !Array.isArray(right)) return false;
  const normalize = (value: unknown) => {
    if (typeof value !== "string") return `invalid:${String(value)}`;
    const key = value.normalize("NFKC").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
    return key === "a r rahman" ? "ar rahman" : key;
  };
  const sortedLeft = left.map(normalize).sort();
  const sortedRight = right.map(normalize).sort();
  return sortedLeft.length === sortedRight.length &&
    sortedLeft.every((value, index) => value === sortedRight[index]);
}

const ListeningContext = createContext<ListeningValue | null>(null);

// The provider and its hook share the same context.
// eslint-disable-next-line react-refresh/only-export-components
export function useListening(): ListeningValue {
  const value = useContext(ListeningContext);
  if (!value) throw new Error("useListening must be used inside <ListeningProvider>");
  return value;
}

export function ListeningProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const toast = useToast();
  const today = useMixDay();
  const [retry, setRetry] = useState(0);
  const session = useMemo(() => ({ uid, retry }), [uid, retry]);
  const [state, setState] = useState(() => ({ session, data: emptyData(uid) }));
  const [activityCounts, setActivityCounts] = useState<ActivityCounts>({
    uid, day: today, plays: 0, searches: 0, playedSongIds: [],
  });

  useEffect(() => {
    if (!uid) return;
    void cleanupOldMusicData(uid, today).catch((error: unknown) => {
      console.error("Could not clean up expired music data:", error);
      toast("Couldn't clean up expired history and mixes.");
    });
    let active = true;
    const updateData = (update: (data: ListeningData) => ListeningData) => {
      if (active) setState((current) => ({
        session,
        data: update(current.session === session ? current.data : emptyData(uid)),
      }));
    };
    const fail = (data: string) => (error: FirestoreError) => {
      console.error(`Could not load ${data}:`, error);
      updateData((current) => ({
        ...current,
        error: listeningErrorMessage(error, data),
      }));
    };
    const historyQuery = query(collection(db, "users", uid, "listeningHistory"), orderBy("playedAt", "desc"), limit(30));
    const unsubHistory = onSnapshot(historyQuery, { includeMetadataChanges: true }, (snapshot) => {
      const history: ListeningEntry[] = [];
      snapshot.forEach((item) => {
        const value = item.data();
        if (typeof value.day === "string" && typeof value.playedAt === "number" && isYouTubeSong(value.song)) {
          history.push({
            id: item.id, day: value.day, playedAt: value.playedAt,
            song: { ...value.song, title: cleanSongTitle(value.song.title) },
          });
        } else {
          console.warn("Skipping invalid listening history entry:", item.id);
        }
      });
      history.sort((a, b) => b.playedAt - a.playedAt);
      updateData((current) => ({ ...current, history, historyLoaded: true, historySynced: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites }));
    }, fail("Listening history"));
    const dailyMixesCollection = collection(db, "users", uid, "dailyMixes");
    const unsubMixes = onSnapshot(dailyMixesCollection, { includeMetadataChanges: true }, (snapshot) => {
      const mixes: DailyMix[] = [];
      [...snapshot.docs]
        .sort((left, right) => right.id.localeCompare(left.id))
        .slice(0, DAILY_MIX_HISTORY_DAYS)
        .forEach((item) => {
          const value = item.data();
          const playlists = readStoredPlaylists(value.playlists);
          const topPicks = readStoredSongLists(value.topPicks);
          if (Array.isArray(value.basedOn) && value.basedOn.every((name: unknown) => typeof name === "string")) {
            const playlistsAreValid = !!playlists && isDailyPlaylistCollection(playlists);
            if (!playlistsAreValid) console.warn("Ignoring stale playlists in saved daily mix:", item.id);
            mixes.push({
              day: item.id, songs: playlistsAreValid ? playlists[0].songs : [], basedOn: value.basedOn,
              ...(playlistsAreValid ? { playlists } : {}),
              ...(topPicks ? { topPicks } : {}),
              ...(Array.isArray(value.trendingSongs) && readStoredSongList(value.trendingSongs)
                ? { trendingSongs: readStoredSongList(value.trendingSongs)! } : {}),
              ...(typeof value.rulesVersion === "number" ? { rulesVersion: value.rulesVersion } : {}),
              ...(Array.isArray(value.singers) && value.singers.every((name: unknown) => typeof name === "string") ? { singers: value.singers } : {}),
              ...(Array.isArray(value.languages) && value.languages.every((language: unknown) => typeof language === "string") ? { languages: value.languages } : {}),
            });
          } else {
            console.warn("Ignoring invalid saved daily mix; it will be regenerated:", item.id);
          }
        });
      updateData((current) => ({
        ...current, mixes, mixesLoaded: true, mixesSynced: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites,
        error: current.error === "Couldn't read a saved daily mix. Check your account data." ? "" : current.error,
      }));
    }, fail("Daily mixes"));
    const weeklyMixesCollection = collection(db, "users", uid, "weeklyMixes");
    const unsubWeeklyMixes = onSnapshot(weeklyMixesCollection, { includeMetadataChanges: true }, (snapshot) => {
      const weeklyMixes: WeeklyMix[] = [];
      [...snapshot.docs]
        .sort((left, right) => right.id.localeCompare(left.id))
        .slice(0, WEEKLY_MIX_HISTORY_COUNT)
        .forEach((item) => {
          const mix = readStoredWeeklyMix(item.id, item.data());
          if (mix) {
            weeklyMixes.push(mix);
          } else {
            console.warn("Ignoring invalid saved weekly mixes:", item.id);
          }
        });
      updateData((current) => ({
        ...current, weeklyMixes, weeklyMixesLoaded: true,
        error: current.error === "Couldn't read saved weekly mixes. Check your account data." ? "" : current.error,
      }));
    }, fail("Weekly mixes"));
    void migrateActivityStatsToTaste(uid, getActivityStats(uid)).then((migrated) => {
      if (migrated) clearActivityStats(uid);
    }).catch((error: unknown) => {
      console.error("Could not migrate offline listening taste:", error);
    });
    const unsubTaste = onSnapshot(doc(db, "users", uid, "recommendationData", "taste"), { includeMetadataChanges: true }, (snapshot) => {
      const value = snapshot.data();
      const artists = value?.artists && typeof value.artists === "object" ? value.artists as Record<string, number> : {};
      const languages = value?.languages && typeof value.languages === "object" ? value.languages as Record<string, number> : {};
      const searches = value?.searches && typeof value.searches === "object" ? value.searches as Record<string, number> : {};
      updateData((current) => ({
        ...current,
        taste: {
          ...emptyTaste(typeof value?.updatedAt === "number" ? value.updatedAt : Date.now()),
          ...value,
          artists, languages, searches,
          chosenArtists: Array.isArray(value?.chosenArtists) ? value.chosenArtists : [],
          dailySongCounts: value?.dailySongCounts && typeof value.dailySongCounts === "object"
            ? value.dailySongCounts as Record<string, Record<string, number>>
            : {},
        },
        tasteLoaded: true,
      }));
    }, fail("Taste profile"));
    const unsubSearches = onSnapshot(doc(db, "users", uid, "recommendationData", "searches"), { includeMetadataChanges: true }, (snapshot) => {
      const value: unknown = snapshot.data()?.queries;
      if (snapshot.exists() && (!Array.isArray(value) || !value.every((query: unknown) => typeof query === "string"))) {
        console.error("Invalid saved search history.");
        updateData((current) => ({ ...current, error: "Couldn't read saved searches. Check your account data." }));
        return;
      }
      updateData((current) => ({
        ...current, searches: Array.isArray(value) ? value : [], searchesLoaded: true,
        searchesSynced: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites,
      }));
    }, fail("Search history"));
    return () => { active = false; unsubHistory(); unsubMixes(); unsubWeeklyMixes(); unsubSearches(); unsubTaste(); };
  }, [uid, session, today, toast]);

  const recordListen = useCallback(async (song: Song, sourceId = "") => {
    if (!uid || !isYouTubeSong(song)) return;
    setActivityCounts((current) => current.uid === uid && current.day === today
      ? {
        ...current, plays: current.plays + 1,
        playedSongIds: [...new Set([...current.playedSongIds, song.videoId ?? song.id])],
      }
      : { uid, day: today, plays: 1, searches: 0, playedSongIds: [song.videoId ?? song.id] });
    const playedAt = Date.now();
    try {
      const songId = song.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const ref = doc(db, "users", uid, "listeningHistory", songId);
      await setDoc(ref, {
        song: storedSong(song), playedAt, day: localDay(new Date(playedAt)),
        expiresAt: Timestamp.fromMillis(playedAt + 15 * 24 * 60 * 60_000),
      });
    } catch (error) {
      console.error("Could not save listening history:", error);
      toast("Couldn't save this listen to your history.");
      recordPlayCount(uid, song, new Date(playedAt));
      return;
    }
    try {
      await writeDailyPlayCount(uid, song, playedAt);
    } catch (error) {
      console.error("Could not save daily play statistics:", error);
      recordPlayCount(uid, song, new Date(playedAt));
    }
    void pruneListeningHistory(uid).catch((error: unknown) => {
      console.error("Could not prune listening history:", error);
      toast("Couldn't trim your listening history.");
    });
    void recordTasteEvent(uid, {
      type: "listen", song, fromSearch: sourceId.startsWith("search:"),
    }, playedAt).catch((error: unknown) => {
      console.error("Could not update listening taste:", error);
      toast("Couldn't update your learned music taste.");
    });
  }, [uid, today, toast]);

  const recordSearch = useCallback(async (query: string) => {
    const text = query.trim();
    if (!uid || !text) return;
    setActivityCounts((current) => current.uid === uid && current.day === today
      ? { ...current, searches: current.searches + 1 }
      : { uid, day: today, plays: 0, searches: 1, playedSongIds: [] });
    void recordTasteEvent(uid, { type: "search", query: text }).catch((error: unknown) => {
      console.error("Could not update search taste:", error);
      toast("Couldn't update your learned music taste.");
    });
    const ref = doc(db, "users", uid, "recommendationData", "searches");
    try {
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const existing: unknown = snapshot.data()?.queries;
        if (snapshot.exists() && (!Array.isArray(existing) || !existing.every((item: unknown) => typeof item === "string"))) {
          throw new Error("Invalid saved search history.");
        }
        const searches: string[] = Array.isArray(existing) ? existing : [];
        transaction.set(ref, { queries: [text, ...searches.filter((item) => item.toLowerCase() !== text.toLowerCase())].slice(0, 10) });
      });
    } catch (error) {
      console.error("Could not save search history:", error);
      toast("Couldn't save this search for recommendations.");
      recordSearchCount(uid, text);
    }
  }, [uid, today, toast]);

  const saveMix = useCallback(async (mix: DailyMix) => {
    if (!uid) throw new Error("Sign in to save a daily mix.");
    if (!mix.playlists || !isDailyPlaylistCollection(mix.playlists)) {
      throw new Error("A daily mix must contain three to six valid playlists.");
    }
    const playlistList = mix.playlists;
    const ref = doc(db, "users", uid, "dailyMixes", mix.day);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const playlists = playlistList.map((playlist) => ({ name: playlist.name, songs: playlist.songs.map(storedMixSong) }));
      const topPicks = mix.topPicks?.map((songs) => ({ songs: songs.map(storedMixSong) }));
      const trendingSongs = mix.trendingSongs?.map(storedMixSong);
      const existing = snapshot.data() ?? {};
      const existingPlaylists = readStoredPlaylists(existing.playlists);
      if (snapshot.exists() && existingPlaylists && isDailyPlaylistCollection(existingPlaylists)) return;
      const singerList = mix.singers ?? mix.basedOn;
      const invalidExistingData = existing && (
        !Array.isArray(existing.basedOn) || !existing.basedOn.every((name: unknown) => typeof name === "string") ||
        !isDailyPlaylistCollection(existingPlaylists ?? [])
      );
      const changed = existing && (
        invalidExistingData ||
        mix.force === true ||
        existing.rulesVersion !== mix.rulesVersion ||
        !sameSet(existing.singers ?? [], singerList) ||
        !sameSet(existing.languages ?? [], mix.languages ?? [])
      );
      const replacement = {
        basedOn: mix.basedOn,
        playlists,
        ...(topPicks ? { topPicks } : {}),
        ...(trendingSongs ? { trendingSongs } : {}),
        ...(mix.rulesVersion !== undefined ? { rulesVersion: mix.rulesVersion } : {}),
        ...(mix.singers ? { singers: mix.singers } : {}),
        ...(mix.languages ? { languages: mix.languages } : {}),
      };
      if (!snapshot.exists() || changed) {
        transaction.set(ref, replacement);
      }
    });
  }, [uid]);

  const saveWeeklyMix = useCallback(async (mix: WeeklyMix) => {
    if (!uid) throw new Error("Sign in to save weekly mixes.");
    if (!isDailyPlaylistCollection(mix.playlists)) {
      throw new Error("Weekly mixes must contain three to six valid playlists.");
    }
    const ref = doc(db, "users", uid, "weeklyMixes", mix.weekStart);
    return runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const existing = snapshot.exists() ? readStoredWeeklyMix(mix.weekStart, snapshot.data()) : null;
      if (existing) return existing;
      const data = {
        playlists: mix.playlists.map((playlist) => ({ name: playlist.name, songs: playlist.songs.map(storedMixSong) })),
        rulesVersion: mix.rulesVersion, singers: mix.singers, languages: mix.languages,
      };
      const saved = readStoredWeeklyMix(mix.weekStart, data);
      if (!saved) throw new Error("Weekly mixes contain invalid stored songs.");
      transaction.set(ref, data);
      return saved;
    });
  }, [uid]);

  const visible = state.session === session ? state.data : emptyData(uid);
  const visibleActivity = activityCounts.uid === uid && activityCounts.day === today
    ? activityCounts : { uid, day: today, plays: 0, searches: 0, playedSongIds: [] };
  const retryListening = useCallback(() => setRetry((value) => value + 1), []);
  return <ListeningContext.Provider value={{
    ...visible, activityPlayCount: visibleActivity.plays, activitySearchCount: visibleActivity.searches,
    activityPlayedSongIds: visibleActivity.playedSongIds,
    recordListen, recordSearch, saveMix, saveWeeklyMix, retryListening,
  }}>{children}</ListeningContext.Provider>;
}
