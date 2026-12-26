import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { YTNamespace } from "./youtube";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_YOUTUBE_API_KEY", "test-key");
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.stubGlobal("localStorage", {
    get length() { return storage.size; },
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    key: (index: number) => [...storage.keys()][index] ?? null,
  });
  vi.stubGlobal("navigator", { language: "en-US" });
  vi.stubGlobal("document", {
    createElement: () => ({
      value: "",
      set innerHTML(value: string) { this.value = value; },
    }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const video = (id: string, title: string, channelTitle = "Artist") => ({
  id, snippet: { title, channelTitle },
  contentDetails: { duration: "PT3M" }, status: { embeddable: true },
});

describe("YouTube discovery", () => {
  it("requests one search page at a time and returns its continuation token", async () => {
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: [{ id: { videoId: "one" } }], nextPageToken: "next" }
        : { items: [video("one", "Artist - Song")] },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongsPage } = await import("./youtube");
    const page = await searchSongsPage("artist", "previous");
    expect(page.songs.map((song) => song.id)).toEqual(["yt:one"]);
    expect(page.nextPageToken).toBe("next");
    expect(fetch.mock.calls[0][0].searchParams.get("maxResults")).toBe("50");
    expect(fetch.mock.calls[0][0].searchParams.get("pageToken")).toBe("previous");
  });

  it("removes music video wording from searched song titles", async () => {
    const items = [
      video("plain", "Artist - Plain Song Music Video"),
      video("official", "Artist - Official Song - Official Music Video"),
      video("bracketed", "Artist - Bracketed Song (Official Music Video)"),
      video("middle", "So High | Official Music Video | Sidhu Moose Wala ft. BYG BYRD | Humble Music"),
      video("resolution", "Rabb Wangu (8K Full Video) : Jass Manak", "Artist - Topic"),
    ];
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: items.map(({ id: videoId }) => ({ id: { videoId } })) }
        : { items },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongsPage } = await import("./youtube");
    const songs = (await searchSongsPage("artist")).songs;

    expect(songs.find((song) => song.videoId === "plain")?.title).toBe("Artist - Plain Song");
    expect(songs.find((song) => song.videoId === "official")?.title).toBe("Artist - Official Song");
    expect(songs.find((song) => song.videoId === "bracketed")?.title).toBe("Artist - Bracketed Song");
    expect(songs.find((song) => song.videoId === "middle")?.title).toBe("So High | Sidhu Moose Wala ft. BYG BYRD | Humble Music");
    expect(songs.find((song) => song.videoId === "resolution")?.title).toBe("Rabb Wangu : Jass Manak");
  });

  it("uses the preferred language to rank singer searches", async () => {
    const fetch = vi.fn(async (url: URL) => ({
      ok: true, json: async () => url.pathname.endsWith("/search") ? { items: [] } : { items: [] },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongs } = await import("./youtube");
    await searchSongs("A. R. Rahman songs", "ta");
    expect(fetch.mock.calls[0][0].searchParams.get("q")).toBe("A. R. Rahman songs");
    expect(fetch.mock.calls[0][0].searchParams.get("relevanceLanguage")).toBe("ta");
  });

  it("does not make a YouTube request when a soft refresh has no cached search", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { searchSongs } = await import("./youtube");
    const songs = await searchSongs("not cached", "en", { uid: "soft-user", day: "2026-12-18" }, undefined, true);
    expect(songs).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("chooses trending region from languages, then manual region, then an informative locale", async () => {
    const { deriveTrendingRegion } = await import("./youtube");
    expect(deriveTrendingRegion(["ta"], [], "GB", "en-US")).toBe("IN");
    expect(deriveTrendingRegion(["en"], ["es"], "GB", "en-US")).toBe("ES");
    expect(deriveTrendingRegion(["en"], [], "GB", "en-US")).toBe("GB");
    expect(deriveTrendingRegion(["en"], [], "", "en")).toBe("");
  });

  it("reports player API network failures and allows retry", async () => {
    const scripts: Array<{ onerror: (() => void) | null; remove: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const script = { onerror: null, remove: vi.fn() };
        scripts.push(script);
        return script;
      },
      head: { appendChild: vi.fn() },
    });
    const browser = {
      YT: undefined as YTNamespace | undefined,
      onYouTubeIframeAPIReady: undefined as (() => void) | undefined,
      setTimeout: (callback: TimerHandler, delay?: number) =>
        globalThis.setTimeout(callback, delay) as unknown as number,
      clearTimeout: (timer: number) => globalThis.clearTimeout(timer),
    };
    vi.stubGlobal("window", browser);

    const { loadYouTubeApi } = await import("./youtube");
    const failedRequest = loadYouTubeApi();
    scripts[0].onerror?.();
    await expect(failedRequest).rejects.toThrow("Could not reach YouTube's player service");
    expect(scripts[0].remove).toHaveBeenCalledOnce();

    const retry = loadYouTubeApi();
    const api = { Player: vi.fn() } as unknown as YTNamespace;
    browser.YT = api;
    browser.onYouTubeIframeAPIReady?.();
    await expect(retry).resolves.toBe(api);
  });

  it("includes search results from ninety seconds through eight minutes, inclusive", async () => {
    const items = [
      { ...video("below", "Artist - Below"), contentDetails: { duration: "PT1M29S" } },
      { ...video("minimum", "Artist - Minimum"), contentDetails: { duration: "PT1M30S" } },
      { ...video("maximum", "Artist - Maximum"), contentDetails: { duration: "PT8M" } },
      { ...video("above", "Artist - Above"), contentDetails: { duration: "PT8M1S" } },
    ];
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: items.map(({ id: videoId }) => ({ id: { videoId } })) }
        : { items },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongsPage } = await import("./youtube");
    expect((await searchSongsPage("artist")).songs.map((song) => song.videoId)).toEqual(["minimum", "maximum"]);
  });

  it("keeps only songs in search results and suggestions", async () => {
    const minutes = (v: ReturnType<typeof video>, duration: string) => ({ ...v, contentDetails: { duration } });
    const items = [
      video("official", "Artist - Song (Official Video)"),
      video("vevo", "Song", "ArtistVEVO"),
      { ...video("track", "Song", "Artist - Topic"), snippet: { title: "Song", channelTitle: "Artist - Topic", description: "Provided to YouTube by Label\n\nSong · Artist" } },
      minutes({ ...video("epic", "Long Song", "Artist - Topic") }, "PT14M"),
      video("remix", "Song (Remix)"),
      video("discussion", "Artist on writing the new album"),
      video("story", "Artist - The Story Behind Song"),
      video("pod", "Music Podcast Ep. 12"),
      video("talk", "Artist Interview"),
      minutes(video("mix", "Chill Mix (Official Audio)"), "PT1H2M"),
      { ...video("live", "Artist - Song"), snippet: { title: "Artist - Song", channelTitle: "A", liveBroadcastContent: "live" } },
      minutes(video("short", "Artist - Song"), "PT20S"),
    ];
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: items.map(({ id: videoId }) => ({ id: { videoId } })) }
        : { items },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongsPage } = await import("./youtube");
    expect((await searchSongsPage("artist")).songs.map((song) => song.videoId))
      .toEqual(["official"]);
  });

  it("only rejects song-title words like meaning when they indicate spoken content", async () => {
    const items = [
      video("meaning-song", "Singer - Meaning (Official Music Video)"),
      video("podcast-meaning", "Singer - Meaning of the song podcast episode 3"),
      video("cover-only", "Singer - Song cover"),
      video("bare-mismatch", "Other Singer - Song", "Unrelated Channel"),
      video("bare-artist-channel", "Artist - Song", "Artist"),
    ];
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: items.map(({ id: videoId }) => ({ id: { videoId } })) }
        : { items },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongsPage } = await import("./youtube");
    expect((await searchSongsPage("song")).songs.map((item) => item.videoId))
      .toEqual(["bare-artist-channel", "meaning-song"]);
  });

  it("ranks search results by the words entered", async () => {
    const items = [
      video("first", "Other Artist - Song", "Other Artist"),
      video("best", "Typed Singer - Typed Song", "Typed Singer - Topic"),
    ];
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: items.map(({ id: videoId }) => ({ id: { videoId } })) }
        : { items },
    }));
    vi.stubGlobal("fetch", fetch);
    const { searchSongsPage } = await import("./youtube");
    expect((await searchSongsPage("typed singer")).songs.map((item) => item.videoId))
      .toEqual(["best", "first"]);
  });

  it("collapses title variants but preserves explicitly live versions", async () => {
    const { uniqueSearchSongs } = await import("./youtube");
    const song = (id: string, title: string, artist: string) => ({
      id, title, artist, source: "youtube" as const, videoId: id,
    });
    expect(uniqueSearchSongs([
      song("1", "Artist - Song (Official Video)", "ArtistVEVO"),
      song("2", "Song (Lyrics)", "Artist"),
      song("3", "Song", "Another Artist"),
      song("4", "Song (Live)", "Artist"),
    ]).map((item) => item.id)).toEqual(["1", "4"]);
  });

  it("searches for the same artist and appends only new matching songs", async () => {
    const items = [
      video("one", "Artist - Song (Official Video)", "ArtistVEVO"),
      video("two", "Another song", "Artist - Topic"),
      video("three", "Different song", "Other Artist - Topic"),
    ];
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search")
        ? { items: items.map(({ id: videoId }) => ({ id: { videoId } })) }
        : { items },
    }));
    vi.stubGlobal("fetch", fetch);
    const { appendRelatedSongs, searchArtistSongs } = await import("./youtube");
    const related = await searchArtistSongs("Artist");
    expect(fetch.mock.calls[0][0].searchParams.get("q")).toBe("Artist songs");
    expect(related.map((song) => song.videoId)).toEqual(["one", "two"]);
    const first = { id: "yt:one", videoId: "one", title: "Song", artist: "Artist", source: "youtube" as const };
    const queue = [first, first];
    expect(appendRelatedSongs(queue, related).map((song) => song.videoId)).toEqual(["one", "one", "two"]);
  });

  it("deduplicates trending songs and requests a fresh chart on the next local day", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 27, 12));
    const fetch = vi.fn(async () => ({
      ok: true, json: async () => ({
        items: [video("one", "Artist - Song (Official Video)"), video("two", "Artist - Song (Lyrics)")],
      }),
    }));
    vi.stubGlobal("fetch", fetch);
    const { trendingSongs } = await import("./youtube");
    expect(await trendingSongs()).toHaveLength(1);
    await trendingSongs();
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2026, 10, 28, 12));
    await trendingSongs();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("removes alternate uploads without merging different artists or live versions", async () => {
    const fetch = vi.fn(async () => ({
      ok: true, json: async () => ({ items: [
        video("one", "Artist - Song (Official Video)", "ArtistVEVO"),
        video("two", "Song (Lyrics)", "Artist - Topic"),
        video("three", "Song | Official Audio"),
        video("four", "Another Artist - Song", "Another Artist"),
        video("five", "Artist - Song (Live)", "Artist"),
      ] }),
    }));
    vi.stubGlobal("fetch", fetch);
    const { trendingSongs } = await import("./youtube");
    expect((await trendingSongs()).map((song) => song.videoId)).toEqual(["one", "five"]);
  });

  it("reuses trending results stored in localStorage", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 27, 12));
    const fetch = vi.fn(async () => ({
      ok: true, json: async () => ({ items: [video("one", "Artist - Song"), video("two", "Song")] }),
    }));
    vi.stubGlobal("fetch", fetch);
    const { trendingSongs } = await import("./youtube");
    expect((await trendingSongs()).map((song) => song.videoId)).toEqual(["one"]);
    await trendingSongs();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("limits uncached generation searches to five per user and mix day", async () => {
    const fetch = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => url.pathname.endsWith("/search") ? { items: [] } : { items: [] },
    }));
    vi.stubGlobal("fetch", fetch);
    const { isDailyQuotaExhausted, isYouTubeQuotaError, searchSongs } = await import("./youtube");
    const budget = { uid: "user-1", day: "2026-12-18" };
    for (let index = 0; index < 5; index += 1) {
      await searchSongs(`query ${index}`, "en", budget);
    }
    let searchLimit: unknown;
    try {
      await searchSongs("query 5", "en", budget);
    } catch (error) {
      searchLimit = error;
    }
    expect(searchLimit).toMatchObject({ name: "YouTubeSearchLimitError" });
    expect(isYouTubeQuotaError(searchLimit)).toBe(false);
    expect(isDailyQuotaExhausted(budget)).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("halts searches for the day after a YouTube quota error", async () => {
    const fetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: "Quota exceeded", errors: [{ reason: "quotaExceeded" }] } }),
    }));
    vi.stubGlobal("fetch", fetch);
    const { isDailyQuotaExhausted, searchSongs } = await import("./youtube");
    const budget = { uid: "user-2", day: "2026-12-18" };
    await expect(searchSongs("first", "en", budget)).rejects.toThrow("Quota exceeded");
    expect(isDailyQuotaExhausted(budget)).toBe(true);
    await expect(searchSongs("second", "en", budget)).rejects.toThrow("quota");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
