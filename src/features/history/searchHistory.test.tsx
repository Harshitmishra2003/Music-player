import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ListeningProvider, useListening } from "./ListeningContext";
import type { DailyMix } from "./ListeningContext";

const state = vi.hoisted(() => ({
  uid: "user-1",
  queries: [] as string[],
  set: vi.fn(),
  update: vi.fn(),
  mix: null as { playlists?: DailyMix["playlists"] } | null,
  toast: vi.fn(),
  fail: false,
}));

vi.mock("@/features/auth", () => ({ useAuth: () => ({ user: state.uid ? { uid: state.uid } : null }) }));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/shared/Toast", () => ({ useToast: () => state.toast }));
vi.mock("firebase/firestore", () => ({
  doc: (...path: unknown[]) => path.slice(1).join("/"),
  collection: vi.fn(),
  addDoc: vi.fn(),
  onSnapshot: vi.fn(),
  runTransaction: async (_db: unknown, callback: (transaction: unknown) => Promise<void>) => {
    if (state.fail) throw new Error("offline");
    await callback({
      get: async (ref: string) => ref.includes("/dailyMixes/")
        ? { exists: () => state.mix !== null, data: () => state.mix }
        : { exists: () => true, data: () => ({ queries: state.queries }) },
      set: state.set,
      update: state.update,
    });
  },
}));

let recordSearch: (query: string) => Promise<void>;
let saveMix: (mix: DailyMix) => Promise<void>;
function Capture() {
  // Capture the provider callback during server rendering for these tests.
  // eslint-disable-next-line react-hooks/globals
  recordSearch = useListening().recordSearch;
  // eslint-disable-next-line react-hooks/globals
  saveMix = useListening().saveMix;
  return null;
}

beforeEach(() => {
  state.uid = "user-1";
  state.queries = [];
  state.fail = false;
  state.mix = null;
  state.set.mockReset();
  state.update.mockReset();
  state.toast.mockReset();
  renderToStaticMarkup(<ListeningProvider><Capture /></ListeningProvider>);
});

describe("daily mix persistence", () => {
  const songs = Array.from({ length: 20 }, (_, index) => ({
    id: `yt:${index}`, videoId: String(index), title: `Song ${index}`, artist: "Artist",
    source: "youtube" as const, duration: 180,
  }));
  const playlists = Array.from({ length: 5 }, (_, index) => ({ name: `Artist · Mix ${index + 1}`, songs }));
  const mix: DailyMix = { day: "2026-12-03", songs, basedOn: ["Artist"], playlists };

  it("adds playlists to an existing daily mix without replacing the original", async () => {
    state.mix = {};
    await saveMix(mix);
    expect(state.update).toHaveBeenCalledWith("users/user-1/dailyMixes/2026-12-03", { playlists });
    expect(state.set).not.toHaveBeenCalled();
  });

  it("does not overwrite playlists already saved by another client", async () => {
    state.mix = { playlists };
    await saveMix(mix);
    expect(state.set).not.toHaveBeenCalled();
    expect(state.update).not.toHaveBeenCalled();
  });

  it("saves all five playlists in a new daily mix", async () => {
    await saveMix(mix);
    expect(state.set).toHaveBeenCalledWith("users/user-1/dailyMixes/2026-12-03", {
      songs, basedOn: ["Artist"], playlists,
    });
  });
});

describe("saved searches", () => {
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
