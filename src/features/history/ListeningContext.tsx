import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { addDoc, collection, doc, onSnapshot, runTransaction } from "firebase/firestore";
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
}

export interface DailyMix {
  day: string;
  songs: Song[];
  basedOn: string[];
}

interface ListeningData {
  uid: string;
  history: ListeningEntry[];
  mixes: DailyMix[];
  historyLoaded: boolean;
  mixesLoaded: boolean;
  historySynced: boolean;
  mixesSynced: boolean;
  error: string;
}

interface ListeningValue extends ListeningData {
  recordListen: (song: Song) => Promise<void>;
  saveMix: (mix: DailyMix) => Promise<void>;
  retryListening: () => void;
}

const emptyData = (uid: string): ListeningData => ({
  uid, history: [], mixes: [], historyLoaded: false, mixesLoaded: false, historySynced: false, mixesSynced: false, error: "",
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
  };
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
    const fail = (error: FirestoreError) => {
      console.error("Could not load listening data:", error);
      updateData((current) => ({
        ...current,
        error: listeningErrorMessage(error),
      }));
    };
    const unsubHistory = onSnapshot(collection(db, "users", uid, "listeningHistory"), { includeMetadataChanges: true }, (snapshot) => {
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
      updateData((current) => ({ ...current, history, historyLoaded: true, historySynced: !snapshot.metadata.fromCache }));
    }, fail);
    const unsubMixes = onSnapshot(collection(db, "users", uid, "dailyMixes"), { includeMetadataChanges: true }, (snapshot) => {
      const mixes: DailyMix[] = [];
      snapshot.forEach((item) => {
        const value = item.data();
        if (Array.isArray(value.songs) && value.songs.every(isYouTubeSong) &&
            Array.isArray(value.basedOn) && value.basedOn.every((name: unknown) => typeof name === "string")) {
          mixes.push({ day: item.id, songs: value.songs, basedOn: value.basedOn });
        } else {
          console.warn("Skipping invalid daily mix:", item.id);
        }
      });
      updateData((current) => ({ ...current, mixes, mixesLoaded: true, mixesSynced: !snapshot.metadata.fromCache }));
    }, fail);
    return () => { active = false; unsubHistory(); unsubMixes(); };
  }, [uid, session]);

  const recordListen = useCallback(async (song: Song) => {
    if (!uid || !isYouTubeSong(song)) return;
    const playedAt = Date.now();
    try {
      await addDoc(collection(db, "users", uid, "listeningHistory"), {
        song: storedSong(song), playedAt, day: localDay(new Date(playedAt)),
      });
    } catch (error) {
      console.error("Could not save listening history:", error);
      toast("Couldn't save this listen to your history.");
    }
  }, [uid, toast]);

  const saveMix = useCallback(async (mix: DailyMix) => {
    if (!uid) throw new Error("Sign in to save a daily mix.");
    const ref = doc(db, "users", uid, "dailyMixes", mix.day);
    await runTransaction(db, async (transaction) => {
      if (!(await transaction.get(ref)).exists()) {
        transaction.set(ref, { songs: mix.songs.map(storedSong), basedOn: mix.basedOn });
      }
    });
  }, [uid]);

  const visible = state.session === session ? state.data : emptyData(uid);
  const retryListening = useCallback(() => setRetry((value) => value + 1), []);
  return <ListeningContext.Provider value={{ ...visible, recordListen, saveMix, retryListening }}>{children}</ListeningContext.Provider>;
}
