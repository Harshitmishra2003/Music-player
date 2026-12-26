import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ListeningProvider, useListening } from "./ListeningContext";
import type { DailyMix } from "./ListeningContext";
import type { Song } from "@/shared/types";

const state = vi.hoisted(() => ({
  uid: "user-1",
  queries: [] as string[],
  set: vi.fn(),
  update: vi.fn(),
  mix: null as {
    songs?: DailyMix["songs"];
    basedOn?: string[];
    playlists?: DailyMix["playlists"];
    topPicks?: DailyMix["topPicks"];
    rulesVersion?: number;
    singers?: string[];
    languages?: string[];
  } | null,
  weekly: null as {
    playlists?: DailyMix["playlists"];
    rulesVersion?: number;
    singers?: string[];
    languages?: string[];
  } | null,
  toast: vi.fn(),
  fail: false,
  setDoc: vi.fn(),
  runTransaction: vi.fn(),
  taste: vi.fn(),
}));

vi.mock("@/features/auth", () => ({ useAuth: () => ({ user: state.uid ? { uid: state.uid } : null }) }));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/shared/Toast", () => ({ useToast: () => state.toast }));
vi.mock("./stats", () => ({ recordPlayCount: vi.fn(), recordSearchCount: vi.fn() }));
vi.mock("@/features/music/taste", () => ({
  emptyTaste: () => ({ artists: {}, languages: {}, searches: {}, chosenArtists: [], dailySongCounts: {}, updatedAt: 0 }),
  migrateActivityStatsToTaste: vi.fn(),
  recordTasteEvent: state.taste,
}));
vi.mock("firebase/firestore", () => ({
  doc: (...path: unknown[]) => path.slice(1).join("/"),
  collection: vi.fn(),
  addDoc: vi.fn(),
  onSnapshot: vi.fn(),
  setDoc: state.setDoc,
  getDocs: async () => ({ docs: [], empty: true }),
  startAfter: vi.fn(),
  increment: (value: number) => `increment:${value}`,
  writeBatch: () => ({ delete: vi.fn(), commit: vi.fn() }),
  Timestamp: { fromMillis: (value: number) => ({ millis: value }) },
  runTransaction: async (_db: unknown, callback: (transaction: unknown) => Promise<void>) => {
    if (state.fail) throw new Error("offline");
    state.runTransaction();
    return callback({
      get: async (ref: string) => ref.includes("/dailyMixes/")
        ? { exists: () => state.mix !== null, data: () => state.mix }
        : ref.includes("/weeklyMixes/")
          ? { exists: () => state.weekly !== null, data: () => state.weekly }
        : { exists: () => true, data: () => ({ queries: state.queries }) },
      set: state.set,
      update: state.update,
    });
  },
}));

let recordSearch: (query: string) => Promise<void>;
let recordListen: (song: Song, sourceId?: string) => Promise<void>;
let saveMix: (mix: DailyMix) => Promise<void>;
let saveWeeklyMix: ReturnType<typeof useListening>["saveWeeklyMix"];
function Capture() {
  // Capture the provider callback during server rendering for these tests.
  // eslint-disable-next-line react-hooks/globals
  recordSearch = useListening().recordSearch;
  // eslint-disable-next-line react-hooks/globals
  saveMix = useListening().saveMix;
  // eslint-disable-next-line react-hooks/globals
  saveWeeklyMix = useListening().saveWeeklyMix;
  // eslint-disable-next-line react-hooks/globals
  recordListen = useListening().recordListen;
  return null;
}

beforeEach(() => {
  state.uid = "user-1";
  state.queries = [];
  state.fail = false;
  state.mix = null;
  state.weekly = null;
  state.set.mockReset();
  state.update.mockReset();
  state.toast.mockReset();
  state.setDoc.mockReset();
  state.runTransaction.mockReset();
  state.taste.mockReset().mockResolvedValue(undefined);
  renderToStaticMarkup(<ListeningProvider><Capture /></ListeningProvider>);
});

describe("daily mix persistence", () => {
  const songs = Array.from({ length: 20 }, (_, index) => ({
    id: `yt:${index}`, videoId: String(index), title: `Song ${index}`, artist: "Artist",
    source: "youtube" as const, duration: 180,
  }));
  const playlists = Array.from({ length: 5 }, (_, index) => ({
    name: `Artist · Mix ${index + 1}`,
    songs: songs.map((song) => ({
      ...song, id: `yt:${index}-${song.videoId}`, videoId: `${index}-${song.videoId}`,
      title: `Song ${index}-${song.videoId}`,
    })),
  }));
  const topPicks = Array.from({ length: 4 }, (_, index) =>
    songs.slice(0, 10).map((song) => ({
      ...song, id: `yt:pick-${index}-${song.videoId}`, videoId: `pick-${index}-${song.videoId}`,
      title: `Pick ${index}-${song.videoId}`,
    })));
  const storedSong = (item: Song) => ({
    videoId: item.videoId ?? item.id.replace(/^yt:/, ""), title: item.title, artist: item.artist, duration: item.duration,
  });
  const storedPlaylists = (items: NonNullable<DailyMix["playlists"]>) => items.map(({ name, songs: tracks }) => ({
    name, songs: tracks.map(storedSong),
  }));
  const storedPicks = topPicks.map((list) => ({ songs: list.map(storedSong) }));
  const mix: DailyMix = {
    day: "2026-12-03", songs, basedOn: ["Artist"], playlists, topPicks, rulesVersion: 2, singers: ["Artist"], languages: ["en"],
  };

  it("adds playlists to a compatible saved mix without replacing its original", async () => {
    state.mix = { songs, basedOn: ["Artist"], rulesVersion: 2, singers: ["Artist"], languages: ["en"] };
    await saveMix(mix);
    expect(state.set).toHaveBeenCalledWith("users/user-1/dailyMixes/2026-12-03", {
      basedOn: ["Artist"], playlists: storedPlaylists(playlists), topPicks: storedPicks,
      rulesVersion: 2, singers: ["Artist"], languages: ["en"],
    });
  });

  it("does not overwrite compatible playlists already saved by another client", async () => {
    state.mix = { songs, basedOn: ["Artist"], playlists, rulesVersion: 2, singers: ["Artist"], languages: ["en"] };
    state.mix = { ...state.mix, topPicks };
    await saveMix(mix);
    expect(state.set).not.toHaveBeenCalled();
    expect(state.update).not.toHaveBeenCalled();
  });

  it("saves the playlists and generation metadata in a new daily mix", async () => {
    await saveMix(mix);
    expect(state.set).toHaveBeenCalledWith("users/user-1/dailyMixes/2026-12-03", {
      basedOn: ["Artist"], playlists: storedPlaylists(playlists), topPicks: storedPicks,
      rulesVersion: 2, singers: ["Artist"], languages: ["en"],
    });
  });

  it("keeps a valid daily mix unchanged even when rules, preferences or force changed", async () => {
    state.mix = { songs, basedOn: ["Other"], playlists, rulesVersion: 1, singers: ["Other"], languages: ["en"] };
    await saveMix({ ...mix, force: true });
    expect(state.set).not.toHaveBeenCalled();
    expect(state.update).not.toHaveBeenCalled();
  });

  it("saves three playlists with ten songs", async () => {
    const shortPlaylists = Array.from({ length: 3 }, (_, index) => ({
      name: `Artist · Mix ${index + 1}`,
      songs: songs.slice(0, 10).map((song) => ({
        ...song, id: `yt:short-${index}-${song.videoId}`, videoId: `short-${index}-${song.videoId}`,
        title: `Short ${index}-${song.videoId}`,
      })),
    }));
    const shortMix: DailyMix = {
      ...mix, songs: songs.slice(0, 10),
      playlists: shortPlaylists,
    };
    await saveMix(shortMix);
    expect(state.set).toHaveBeenCalledWith("users/user-1/dailyMixes/2026-12-03", {
      basedOn: ["Artist"],
      playlists: storedPlaylists(shortMix.playlists!),
      topPicks: storedPicks,
      rulesVersion: 2,
      singers: ["Artist"],
      languages: ["en"],
    });
  });

  it("keeps a valid daily mix unchanged when language preferences change", async () => {
    state.mix = { songs, basedOn: ["Artist"], playlists, rulesVersion: 2, singers: ["Artist"], languages: ["hi"] };
    await saveMix(mix);
    expect(state.set).not.toHaveBeenCalled();
    expect(state.update).not.toHaveBeenCalled();
  });

  it("replaces a saved mix with a stale playlist", async () => {
    state.mix = {
      songs, basedOn: ["Artist"], playlists: [{ name: "Old mix", songs: songs.slice(0, 9) }],
      rulesVersion: 2, singers: ["Artist"], languages: ["en"],
    };
    await saveMix(mix);
    expect(state.set).toHaveBeenCalledWith("users/user-1/dailyMixes/2026-12-03", {
      basedOn: ["Artist"], playlists: storedPlaylists(playlists), topPicks: storedPicks,
      rulesVersion: 2, singers: ["Artist"], languages: ["en"],
    });
  });

  it("saves weekly playlists under their week key", async () => {
    const weekly = { weekStart: "2026-12-14", playlists, rulesVersion: 4, singers: ["Artist"], languages: ["en"] };
    const saved = await saveWeeklyMix(weekly);
    expect(state.set).toHaveBeenCalledWith("users/user-1/weeklyMixes/2026-12-14", {
      playlists: storedPlaylists(playlists), rulesVersion: 4, singers: ["Artist"], languages: ["en"],
    });
    expect(saved.playlists).toEqual(playlists);
  });

  it("returns the existing weekly mix without overwriting it after a concurrent save", async () => {
    state.weekly = { playlists, rulesVersion: 1, singers: ["Old artist"], languages: ["hi"] };
    const replacement = playlists.map((playlist) => ({ ...playlist, name: `${playlist.name} changed` }));
    const saved = await saveWeeklyMix({
      weekStart: "2026-12-14", playlists: replacement, rulesVersion: 4, singers: ["Artist"], languages: ["en"],
    });
    expect(state.set).not.toHaveBeenCalled();
    expect(saved.playlists).toEqual(playlists);
    expect(saved.rulesVersion).toBe(1);
  });
});

describe("saved searches", () => {
  it("writes listens with setDoc and marks search-result plays for taste", async () => {
    const song: Song = {
      id: "yt:one", videoId: "one", title: "Song", artist: "Artist",
      source: "youtube", duration: 180,
    };
    await recordListen(song, "search:artist");
    expect(state.setDoc).toHaveBeenCalledTimes(2);
    expect(state.setDoc.mock.calls[0][0]).toBe("users/user-1/listeningHistory/yt_one");
    expect(state.setDoc.mock.calls[0][1]).toMatchObject({ day: expect.any(String), song });
    expect(state.taste).toHaveBeenCalledWith("user-1", {
      type: "listen", song, fromSearch: true,
    }, expect.any(Number));
    expect(state.runTransaction).not.toHaveBeenCalled();
  });

  it("saves submitted searches per account, deduplicated and limited to ten", async () => {
    state.queries = ["JAZZ", ...Array.from({ length: 10 }, (_, index) => `query ${index}`)];
    await recordSearch(" jazz ");
    expect(state.set).toHaveBeenCalledWith("users/user-1/recommendationData/searches", {
      queries: ["jazz", ...state.queries.slice(1, 10)],
    });
  });

  it("ignores empty and signed-out searches", async () => {
    await recordSearch(" ");
    state.uid = "";
    renderToStaticMarkup(<ListeningProvider><Capture /></ListeningProvider>);
    await recordSearch("jazz");
    expect(state.set).not.toHaveBeenCalled();
  });

  it("notifies the user if a search cannot be saved", async () => {
    state.fail = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await recordSearch("jazz");
    expect(state.toast).toHaveBeenCalledWith("Couldn't save this search for recommendations.");
    log.mockRestore();
  });
});
