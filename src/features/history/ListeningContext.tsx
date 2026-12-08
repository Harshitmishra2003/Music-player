import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { collection, doc, limit, onSnapshot, orderBy, query, runTransaction, Timestamp } from "firebase/firestore";
import type { FirestoreError } from "firebase/firestore";
import { useAuth } from "@/features/auth";
import { db } from "@/services/firebase";
import { useToast } from "@/shared/Toast";
import type { Song } from "@/shared/types";
import { localDay } from "./day";
import { listeningErrorMessage } from "./listeningError";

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
}

export interface DailyPlaylist {
  name: string;
  songs: Song[];
}

interface ListeningData {
  uid: string;
  history: ListeningEntry[];
  mixes: DailyMix[];
  searches: string[];
  historyLoaded: boolean;
  mixesLoaded: boolean;
  searchesLoaded: boolean;
  historySynced: boolean;
  mixesSynced: boolean;
  searchesSynced: boolean;
  error: string;
}

interface ListeningValue extends ListeningData {
  recordListen: (song: Song, sourceId?: string) => Promise<void>;
  recordSearch: (query: string) => Promise<void>;
  saveMix: (mix: DailyMix) => Promise<void>;
  retryListening: () => void;
}

const emptyData = (uid: string): ListeningData => ({
  uid, history: [], mixes: [], searches: [], historyLoaded: false, mixesLoaded: false, searchesLoaded: false,
  historySynced: false, mixesSynced: false, searchesSynced: false, error: "",
});

function isYouTubeSong(value: unknown): value is Song {
  if (!value || typeof value !== "object") return false;
  const song = value as Partial<Song>;
  return song.source === "youtube" && typeof song.id === "string" &&
    typeof song.title === "string" && typeof song.artist === "string" &&
    typeof song.videoId === "string" && !!song.videoId;
}

function storedSong(song: Song): Song {
  return {
    id: song.id, title: song.title, artist: song.artist, source: "youtube",
    ...(song.videoId ? { videoId: song.videoId } : {}),
    ...(song.thumbnail ? { thumbnail: song.thumbnail } : {}),
    ...(song.duration !== undefined ? { duration: song.duration } : {}),
    ...(song.description ? { description: song.description } : {}),
    ...(song.language ? { language: song.language } : {}),
    ...(song.kind ? { kind: song.kind } : {}),
  };
}

function isDailyPlaylist(value: unknown): value is DailyPlaylist {
  if (!value || typeof value !== "object") return false;
  const playlist = value as Partial<DailyPlaylist>;
  return typeof playlist.name === "string" && !!playlist.name.trim() &&
    Array.isArray(playlist.songs) && playlist.songs.length === 20 &&
    playlist.songs.every((song) => isYouTubeSong(song) && typeof song.duration === "number" && song.duration > 0 && song.duration < 600) &&
    new Set(playlist.songs.map((song) => song.id)).size === 20;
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
  const [retry, setRetry] = useState(0);
  const session = useMemo(() => ({ uid, retry }), [uid, retry]);
  const [state, setState] = useState(() => ({ session, data: emptyData(uid) }));

  useEffect(() => {
    if (!uid) return;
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
          history.push({ id: item.id, day: value.day, playedAt: value.playedAt, song: value.song });
        } else {
          console.warn("Skipping invalid listening history entry:", item.id);
        }
      });
      history.sort((a, b) => b.playedAt - a.playedAt);
      updateData((current) => ({ ...current, history, historyLoaded: true, historySynced: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites }));
    }, fail("Listening history"));
    const today = localDay(new Date());
    const unsubMixes = onSnapshot(doc(db, "users", uid, "dailyMixes", today), { includeMetadataChanges: true }, (snapshot) => {
      const mixes: DailyMix[] = [];
      if (snapshot.exists()) {
        const value = snapshot.data();
        if (Array.isArray(value.songs) && value.songs.every(isYouTubeSong) &&
            Array.isArray(value.basedOn) && value.basedOn.every((name: unknown) => typeof name === "string") &&
            (value.playlists === undefined || (Array.isArray(value.playlists) && value.playlists.length === 5 && value.playlists.every(isDailyPlaylist)))) {
          mixes.push({ day: snapshot.id, songs: value.songs, basedOn: value.basedOn, ...(value.playlists ? { playlists: value.playlists } : {}) });
        } else {
          console.warn("Skipping invalid daily mix:", snapshot.id);
          updateData((current) => ({ ...current, error: "Couldn't read a saved daily mix. Check your account data." }));
        }
      }
      updateData((current) => ({ ...current, mixes, mixesLoaded: true, mixesSynced: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites }));
    }, fail("Daily mixes"));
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
    return () => { active = false; unsubHistory(); unsubMixes(); unsubSearches(); };
  }, [uid, session]);

  const recordListen = useCallback(async (song: Song) => {
    if (!uid || !isYouTubeSong(song)) return;
    const playedAt = Date.now();
    try {
      const songId = song.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const ref = doc(db, "users", uid, "listeningHistory", songId);
      await runTransaction(db, async (transaction) => {
        transaction.set(ref, {
          song: storedSong(song), playedAt, day: localDay(new Date(playedAt)),
          expiresAt: Timestamp.fromMillis(playedAt + 15 * 24 * 60 * 60_000),
        });
      });
    } catch (error) {
      console.error("Could not save listening history:", error);
      toast("Couldn't save this listen to your history.");
    }
  }, [uid, toast]);

  const recordSearch = useCallback(async (query: string) => {
    const text = query.trim();
    if (!uid || !text) return;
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
    }
  }, [uid, toast]);

  const saveMix = useCallback(async (mix: DailyMix) => {
    if (!uid) throw new Error("Sign in to save a daily mix.");
    const ref = doc(db, "users", uid, "dailyMixes", mix.day);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const playlists = mix.playlists?.map((playlist) => ({ name: playlist.name, songs: playlist.songs.map(storedSong) }));
      if (!snapshot.exists()) {
        transaction.set(ref, { songs: mix.songs.map(storedSong), basedOn: mix.basedOn, ...(playlists ? { playlists } : {}) });
      } else if (playlists && snapshot.data().playlists === undefined) {
        transaction.update(ref, { playlists });
      } else if (snapshot.data().playlists !== undefined &&
          (!Array.isArray(snapshot.data().playlists) || snapshot.data().playlists.length !== 5 || !snapshot.data().playlists.every(isDailyPlaylist))) {
        throw new Error("Couldn't update an invalid saved daily mix.");
      }
    });
  }, [uid]);

  const visible = state.session === session ? state.data : emptyData(uid);
  const retryListening = useCallback(() => setRetry((value) => value + 1), []);
  return <ListeningContext.Provider value={{ ...visible, recordListen, recordSearch, saveMix, retryListening }}>{children}</ListeningContext.Provider>;
}
