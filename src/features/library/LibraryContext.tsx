import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, setDoc, updateDoc, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { useAuth } from "@/features/auth";
import { useToast } from "@/shared/Toast";
import type { Playlist, Song } from "@/shared/types";
import { isAllowedTrack } from "@/shared/duration";
import { cleanSongTitle } from "@/shared/songTitle";
import { cleanSong, likedSaveErrorMessage, toggleLikedSongs } from "./likedSongs";
import { recordTasteEvent } from "@/features/music/taste";

interface LibraryValue {
  /** Every playlist of the signed-in user (including "Liked songs"). */
  lists: Playlist[];
  liked: Playlist | null;
  /** User-created playlists only. */
  playlists: Playlist[];
  libraryLoaded: boolean;
  librarySynced: boolean;
  libraryError: string;
  retryLibrary: () => void;
  /** Files picked from this device (session only — browsers can't persist them). */
  local: Song[];
  addLocal: (files: FileList | File[]) => Song[];
  isLiked: (song: Song) => boolean;
  toggleLike: (song: Song) => Promise<void>;
  createPlaylist: (name: string, firstSong?: Song) => Promise<string | null>;
  savePlaylist: (name: string, songs: Song[]) => Promise<string | null>;
  deletePlaylist: (id: string) => Promise<void>;
  addToPlaylist: (id: string, song: Song) => Promise<void>;
  removeFromPlaylist: (id: string, songId: string) => Promise<void>;
}

const LibraryContext = createContext<LibraryValue | null>(null);
// eslint-disable-next-line react-refresh/only-export-components
export function useLibrary(): LibraryValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error("useLibrary must be used inside <LibraryProvider>");
  return ctx;
}

/** Songs saved by the old version have no id/source — normalise them. */
const normalise = (s: Partial<Song> & { src?: string }, i: number): Song => {
  const source = s.source ?? (s.videoId ? "youtube" : "local");
  const title = s.title ?? "Untitled";
  return {
    id: s.id ?? (s.videoId ? `yt:${s.videoId}` : `legacy:${i}:${title}`),
    title: source === "youtube" ? cleanSongTitle(title) : title,
    artist: s.artist ?? "",
    source,
    videoId: s.videoId,
    src: s.src,
    thumbnail: s.thumbnail,
    duration: s.duration,
    description: s.description,
    language: s.language,
    kind: s.kind,
  };
};

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const toast = useToast();
  const uid = user?.uid ?? "";
  const [retry, setRetry] = useState(0);
  const session = useMemo(() => ({ uid, retry }), [uid, retry]);
  const [library, setLibrary] = useState<{ session: typeof session; lists: Playlist[]; synced: boolean; error: string } | null>(null);
  const [local, setLocal] = useState<Song[]>([]);

  // Live-sync the user's playlists
  useEffect(() => {
    if (!uid) return;
    let active = true;
    const q = query(collection(db, "playlists"), where("userId", "==", uid));
    const unsubscribe = onSnapshot(
      q, { includeMetadataChanges: true },
      (snap) => {
        const next = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: data.name,
            userId: data.userId,
            kind: data.kind ?? "user",
            createdAt: data.createdAt ?? 0,
            songs: ((data.songs ?? []) as Partial<Song>[]).map(normalise).filter(isAllowedTrack),
          } as Playlist;
        });
        next.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
        if (active) setLibrary({ session, lists: next, synced: !snap.metadata.fromCache && !snap.metadata.hasPendingWrites, error: "" });
      },
      (err) => {
        console.error(err);
        if (active) {
          setLibrary({ session, lists: [], synced: false, error: "Couldn't load your library. Check your connection and Firestore rules." });
          toast("Couldn't load your library. Check your Firestore rules.");
        }
      },
    );
    return () => { active = false; unsubscribe(); };
  }, [uid, session, toast]);

  const lists = useMemo(() => library?.session === session && !library.error ? library.lists : [], [library, session]);
  const libraryLoaded = !!uid && library?.session === session && !library.error;
  const librarySynced = libraryLoaded && library?.synced === true;
  const libraryError = library?.session === session ? library.error : "";
  const retryLibrary = useCallback(() => setRetry((value) => value + 1), []);
  const liked = lists.find((l) => l.kind === "liked") ?? null;
  const playlists = useMemo(() => lists.filter((l) => l.kind !== "liked"), [lists]);

  /** Songs must be YouTube songs and the user must be signed in to be saved. */
  const canSave = (song?: Song): boolean => {
    if (!user) { toast("Log in to save music to your account."); return false; }
    if (song && song.source === "local") {
      toast("Local files can't be saved to your account — search for the song instead.");
      return false;
    }
    return true;
  };

  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    try { await fn(); return true; } catch (error) {
      console.error(error);
      toast("Couldn't save that. Please try again.");
      return false;
    }
  };

  const addLocal = useCallback((files: FileList | File[]) => {
    const added: Song[] = Array.from(files)
      .filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|wav|flac|ogg|aac)$/i.test(f.name))
      .map((f) => ({
        id: `local:${f.name}:${f.size}:${f.lastModified}`,
        source: "local" as const,
        title: f.name.replace(/\.[^/.]+$/, ""),
        artist: "",
        src: URL.createObjectURL(f),
      }));
    setLocal((prev) => [...prev, ...added.filter((a) => !prev.some((p) => p.id === a.id))]);
    return added;
  }, []);

  const isLiked = (song: Song) => !!liked?.songs.some((s) => s.id === song.id);

  const toggleLike = async (song: Song) => {
    if (!canSave(song) || !user) return;
    const has = isLiked(song);
    const songs = toggleLikedSongs(liked?.songs ?? [], song);
    try {
      await setDoc(doc(db, "playlists", `liked_${user.uid}`), {
        name: "Liked songs", userId: user.uid, kind: "liked", createdAt: 0, songs,
      });
      if (!has) {
        void recordTasteEvent(user.uid, { type: "like", song }).catch((error: unknown) => {
          console.error("Could not update taste after liking:", error);
          toast("Couldn't update your learned music taste.");
        });
      }
      toast(has ? "Removed from Liked songs" : "Added to Liked songs");
    } catch (error) {
      console.error("Could not save Liked songs:", error);
      toast(likedSaveErrorMessage(error));
    }
  };

  const createPlaylist = async (name: string, firstSong?: Song) => {
    if (!canSave(firstSong) || !user) return null;
    if (!name.trim()) return null;
    let id: string | null = null;
    await run(async () => {
      const ref = await addDoc(collection(db, "playlists"), {
        name: name.trim(), userId: user.uid, kind: "user", createdAt: Date.now(),
        songs: firstSong ? [cleanSong(firstSong)] : [],
      });
      id = ref.id;
    });
    if (id) {
      toast(`Created “${name.trim()}”`);
      if (firstSong) void recordTasteEvent(user.uid, { type: "playlist-add", song: firstSong }).catch((error: unknown) => {
        console.error("Could not update taste after playlist creation:", error);
        toast("Couldn't update your learned music taste.");
      });
    }
    return id;
  };

  const savePlaylist = async (name: string, songs: Song[]) => {
    if (!user || !canSave() || !songs.every((song) => canSave(song))) return null;
    try {
      const ref = await addDoc(collection(db, "playlists"), {
        name, userId: user.uid, kind: "user", createdAt: Date.now(), songs: songs.map(cleanSong),
      });
      songs.forEach((song) => {
        void recordTasteEvent(user.uid, { type: "playlist-add", song }).catch((error: unknown) => {
          console.error("Could not update taste after playlist creation:", error);
          toast("Couldn't update your learned music taste.");
        });
      });
      toast(`Created “${name}”`);
      return ref.id;
    } catch (error) {
      console.error("Could not save playlist:", error);
      toast("Couldn't save that playlist. Please try again.");
      return null;
    }
  };

  const deletePlaylist = async (id: string) => {
    await run(() => deleteDoc(doc(db, "playlists", id)));
  };

  const addToPlaylist = async (id: string, song: Song) => {
    if (!canSave(song) || !user) return;
    const list = lists.find((l) => l.id === id);
    if (!list) return;
    if (list.songs.some((s) => s.id === song.id)) { toast(`Already in “${list.name}”`); return; }
    const saved = await run(() => updateDoc(doc(db, "playlists", id), { songs: [...list.songs, cleanSong(song)] }));
    if (!saved) return;
    void recordTasteEvent(user.uid, { type: "playlist-add", song }).catch((error: unknown) => {
      console.error("Could not update taste after playlist add:", error);
      toast("Couldn't update your learned music taste.");
    });
    toast(`Added to “${list.name}”`);
  };

  const removeFromPlaylist = async (id: string, songId: string) => {
    const list = lists.find((l) => l.id === id);
    if (!list) return;
    await run(() => updateDoc(doc(db, "playlists", id), { songs: list.songs.filter((s) => s.id !== songId) }));
  };

  return (
    <LibraryContext.Provider
      value={{ lists, liked, playlists, libraryLoaded, librarySynced, libraryError, retryLibrary, local, addLocal, isLiked, toggleLike, createPlaylist, savePlaylist, deletePlaylist, addToPlaylist, removeFromPlaylist }}
    >
      {children}
    </LibraryContext.Provider>
  );
}
