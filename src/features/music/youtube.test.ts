import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_YOUTUBE_API_KEY", "test-key");
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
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
    expect(fetch.mock.calls[0][0].searchParams.get("maxResults")).toBe("10");
    expect(fetch.mock.calls[0][0].searchParams.get("pageToken")).toBe("previous");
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
      .toEqual(["official", "epic", "remix"]);
  });

  it("deduplicates uploads across pages without merging different artists or live versions", async () => {
    const { uniqueSearchSongs } = await import("./youtube");
    const song = (id: string, title: string, artist: string) => ({
      id, title, artist, source: "youtube" as const, videoId: id,
    });
    expect(uniqueSearchSongs([
      song("1", "Artist - Song (Official Video)", "ArtistVEVO"),
      song("2", "Song (Lyrics)", "Artist"),
      song("3", "Song", "Another Artist"),
      song("4", "Song (Live)", "Artist"),
    ]).map((item) => item.id)).toEqual(["1", "3", "4"]);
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
      ok: true, json: async () => ({ items: [video("one", "Song"), video("two", "Song")] }),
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
        video("four", "Song", "Another Artist"),
        video("five", "Song (Live)"),
      ] }),
    }));
    vi.stubGlobal("fetch", fetch);
    const { trendingSongs } = await import("./youtube");
    expect((await trendingSongs()).map((song) => song.videoId)).toEqual(["one", "four", "five"]);
  });

  it("deduplicates trending results already cached for today", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 27, 12));
    const cached = [
      { id: "yt:one", title: "Artist - Song", artist: "ArtistVEVO", source: "youtube", videoId: "one" },
      { id: "yt:two", title: "Song", artist: "Artist", source: "youtube", videoId: "two" },
    ];
    sessionStorage.setItem("musicplayer:trending:US:2026-11-27", JSON.stringify({ t: Date.now(), v: cached }));
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { trendingSongs } = await import("./youtube");
    expect((await trendingSongs()).map((song) => song.videoId)).toEqual(["one"]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
