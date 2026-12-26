import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { useLibrary } from "@/features/library";
import { STREAM_QUALITIES, usePlayer } from "@/features/player";
import type { StreamQuality } from "@/features/player";
import { useIsDesktop } from "@/shared/hooks";
import { useListening } from "@/features/history";
import { localDay } from "@/features/history/day";
import { useMixDay } from "@/features/history/mixDay";
import { hasYouTubeKey, searchSongsPage, uniqueSearchSongs } from "@/features/music/youtube";
import { longSongsLast, mergePlaylists, shortSongs, weekStart } from "@/features/music/dailyMix";
import { RULES_VERSION, useMixes } from "@/features/music/useMixes";
import { DailyMixesSection, TopPicksSection, WeeklyPlaylistsSection } from "@/features/music/HomeMixSections";
import {
  dailyMixArchiveEntries, topPicksArchiveEntries,
} from "@/features/music/homeMixSections.utils";
import { SaveRecommendation } from "@/features/music/RecommendedPlaylist";
import { isRecommendation } from "@/features/music/recommendation";
import { DAILY_MIX_HISTORY_DAYS, WEEKLY_MIX_HISTORY_COUNT } from "@/shared/mixConstants";
import { SearchBox } from "@/features/music/SearchBox";
import { ScrollRail } from "@/features/music/ScrollRail";
import type { Song } from "@/shared/types";
import { Art, Card, TrackList } from "@/features/music/parts";
import { HeartIcon, PauseIcon, PlayIcon, ShuffleIcon, TrashIcon, UploadIcon } from "@/shared/icons";
import { AccountSettings } from "./AccountSettings";
import { usePreferencesOptional } from "@/features/preferences";

const LOCAL_SOURCE = { id: "local", name: "On this device" };

/* ---------- small helpers ---------- */
const Skeleton = () => (
  <div className="skeletons" aria-label="Loading">
    {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" />)}
  </div>
);

function KeyMissing() {
  return (
    <div className="notice">
      <b>Music search isn’t configured yet.</b>
      <p>Ask the app administrator to configure music search.</p>
    </div>
  );
}

function AddFilesButton({ children }: { children: ReactNode }) {
  const { addLocal } = useLibrary();
  const { playQueue } = usePlayer();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="pill ghost" onClick={() => ref.current?.click()}><UploadIcon /> {children}</button>
      <input
        ref={ref} type="file" accept="audio/*" multiple hidden
        onChange={(e) => {
          const added = addLocal(e.target.files ?? []);
          if (added.length) playQueue(added, 0, LOCAL_SOURCE);
          e.target.value = "";
        }}
      />
    </>
  );
}

export function HistoryList({ songs, day }: { songs: Song[]; day: string }) {
  const [limit, setLimit] = useState(5);
  return (
    <>
      <div className="history-scroll" role="region" aria-label="Listening history" tabIndex={0}>
        <TrackList songs={songs.slice(0, limit)} source={{ id: `history:${day}`, name: "Listening history" }} empty="No qualifying listens yet." />
      </div>
      {limit < songs.length && <button className="pill ghost history-more" onClick={() => setLimit((value) => value + 5)}>View more</button>}
    </>
  );
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Still up?" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

function archiveDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
    .format(new Date(`${value}T12:00:00`));
}

/* ---------- Home ---------- */
export function HomeView() {
  const { user } = useAuth();
  const { playlists, liked, libraryLoaded, libraryError, retryLibrary } = useLibrary();
  const {
    uid, history, mixes, weeklyMixes, historyLoaded, mixesLoaded, weeklyMixesLoaded, searchesLoaded,
    error: historyError, retryListening,
  } = useListening();
  const preferences = usePreferencesOptional()?.preferences;
  const { playQueue, current } = usePlayer();
  const nav = useNavigate();
  const first = user?.displayName?.split(" ")[0];
  const today = useMixDay();
  const todayLabel = localDay(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayLabel = localDay(yesterdayDate);
  const generated = useMixes(today, current ?? undefined);
  const currentWeek = weekStart(today);
  const [trendingLimit, setTrendingLimit] = useState(10);
  const [listeningRetry, setListeningRetry] = useState<{ uid: string; error: string; minimumElapsed: boolean } | null>(null);

  useEffect(() => {
    if (!listeningRetry || listeningRetry.minimumElapsed || listeningRetry.uid !== uid) return;
    const timer = window.setTimeout(() => {
      setListeningRetry((current) => current === listeningRetry ? { ...current, minimumElapsed: true } : current);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [listeningRetry, uid]);

  const dailyMixArchive = useMemo(() => {
    const entries = new Map(mixes.map((mix) => [mix.day, mix]));
    if (!generated.loading && (generated.dailyPlaylists.length || generated.topPicks.length)) {
      const currentMix = entries.get(today);
      entries.set(today, {
        day: today,
        songs: generated.dailyPlaylists[0]?.songs ?? currentMix?.songs ?? [],
        basedOn: preferences?.singers.map((singer) => singer.name) ?? currentMix?.basedOn ?? [],
        playlists: generated.dailyPlaylists.length ? generated.dailyPlaylists : currentMix?.playlists,
        topPicks: generated.topPicks.length ? generated.topPicks : currentMix?.topPicks,
      });
    }
    return dailyMixArchiveEntries([...entries.values()], DAILY_MIX_HISTORY_DAYS)
      .map(({ day, playlist }) => ({
        ...playlist, name: `${playlist.name} · ${archiveDate(day)}`,
      }));
  }, [mixes, today, generated.loading, generated.dailyPlaylists, generated.topPicks, preferences?.singers]);
  const topPicksArchive = useMemo(() => {
    const entries = new Map(mixes.map((mix) => [mix.day, mix]));
    if (!generated.loading && (generated.dailyPlaylists.length || generated.topPicks.length)) {
      const savedMix = entries.get(today);
      entries.set(today, {
        day: today,
        songs: generated.dailyPlaylists[0]?.songs ?? savedMix?.songs ?? [],
        basedOn: preferences?.singers.map((singer) => singer.name) ?? savedMix?.basedOn ?? [],
        playlists: generated.dailyPlaylists.length ? generated.dailyPlaylists : savedMix?.playlists,
        topPicks: generated.topPicks.length ? generated.topPicks : savedMix?.topPicks,
        singers: preferences?.singers.map((singer) => singer.name) ?? savedMix?.singers ?? [],
      });
    }
    return topPicksArchiveEntries([...entries.values()], DAILY_MIX_HISTORY_DAYS)
      .map(({ day, playlist }) => ({
        ...playlist, name: `${playlist.name} · ${archiveDate(day)}`,
      }));
  }, [mixes, today, generated.loading, generated.dailyPlaylists, generated.topPicks, preferences?.singers]);
  const weeklyArchive = useMemo(() => {
    const entries = new Map(weeklyMixes.map((mix) => [mix.weekStart, mix]));
    if (!generated.loading && generated.weeklyPlaylists.length) {
      const currentMix = entries.get(currentWeek);
      entries.set(currentWeek, {
        weekStart: currentWeek,
        playlists: generated.weeklyPlaylists,
        rulesVersion: currentMix?.rulesVersion ?? RULES_VERSION,
        singers: currentMix?.singers ?? preferences?.singers.map((singer) => singer.name) ?? [],
        languages: currentMix?.languages ?? preferences?.languages ?? [],
      });
    }
    return [...entries.values()]
      .sort((left, right) => right.weekStart.localeCompare(left.weekStart))
      .slice(0, WEEKLY_MIX_HISTORY_COUNT)
      .flatMap((mix) => {
        const playlist = mergePlaylists(
          `Weekly playlist · week of ${archiveDate(mix.weekStart)}`, mix.weekStart, mix.playlists,
        );
        return playlist ? [playlist] : [];
      });
  }, [weeklyMixes, currentWeek, generated.loading, generated.weeklyPlaylists, preferences?.singers, preferences?.languages]);
  const recentListens = shortSongs(history
    .filter((entry) => entry.day === todayLabel || entry.day === yesterdayLabel)
    .map((entry) => entry.song));
  const retryingListening = !!listeningRetry && listeningRetry.uid === uid && !historyError &&
    (!listeningRetry.minimumElapsed || (!historyLoaded || !mixesLoaded || !searchesLoaded));
  const displayedHistoryError = retryingListening ? listeningRetry.error : historyError;
  const trendingTracks = longSongsLast(generated.trendingSongs);
  const waitingForData = !!user && !displayedHistoryError && !libraryError &&
    (!historyLoaded || !mixesLoaded || !weeklyMixesLoaded || !searchesLoaded || !libraryLoaded);

  return (
    <div className="view home-view">
      <header className="home-hero">
        <div>
          <p className="eyebrow">YOUR LISTENING SPACE</p>
          <h1>{greeting()}{first ? `, ${first}` : ""}</h1>
          <p className="muted">A little more of what you love, refreshed every day.</p>
        </div>
        {user && (
          <div className="day-chip" aria-label="Today's date">
            <b>{new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short", year: "numeric" }).format(new Date())}</b>
            <span>Updated for you today</span>
          </div>
        )}
      </header>

      {!hasYouTubeKey && <KeyMissing />}
      {!user && <div className="notice"><b>Make Home yours</b><p>Sign in to save listening history and get a new daily mix.</p><Link className="pill" to="/login">Log in</Link></div>}
      {user && displayedHistoryError && <div className="notice error" aria-live="polite">
        <span>{retryingListening ? "Checking your listening data..." : displayedHistoryError}</span>
        <button className="pill ghost" disabled={retryingListening} onClick={() => {
          setListeningRetry({ uid, error: historyError, minimumElapsed: false });
          retryListening();
        }}>
          {retryingListening && <span className="retry-spinner" aria-hidden="true" />}
          {retryingListening ? "Checking..." : "Try again"}
        </button>
      </div>}
      {user && libraryError && <div className="notice error" aria-live="polite">
        <span>{libraryError}</span><button className="pill ghost" onClick={retryLibrary}>Try again</button>
      </div>}
      {hasYouTubeKey && <TopPicksSection
        playlists={topPicksArchive}
        loading={waitingForData || generated.loading}
      />}

      {user && <DailyMixesSection
        playlists={dailyMixArchive}
        loading={waitingForData || generated.loading}
        activityUnavailable={!!displayedHistoryError || !!libraryError}
      />}

      {hasYouTubeKey && (
        <WeeklyPlaylistsSection
          playlists={weeklyArchive}
          loading={waitingForData || generated.loading}
          signInRequired={!user}
        />
      )}

      {user && (
        <div className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">YOUR HISTORY</p><h2>Listening history</h2></div></div>
          {historyLoaded ? <>
            <section aria-label="Recent listening history">
              <h3>Recent</h3>
              <HistoryList key={`${todayLabel}-${yesterdayLabel}`} songs={recentListens} day={todayLabel} />
            </section>
          </> : !displayedHistoryError && <Skeleton />}
        </div>
      )}

      {user && (liked || playlists.length > 0) && (
        <section className="home-section">
          <div className="home-section-head"><h2>Your library</h2><Link to="/library">View library</Link></div>
          <ScrollRail className="home-rail" label="Your library">
            {liked && <Card title="Liked songs" sub={`${liked.songs.length} songs`} song={liked.songs[0]} onClick={() => nav("/playlist/liked")} />}
            {playlists.map((list) => <Card key={list.id} title={list.name} sub={`${list.songs.length} songs`} song={list.songs[0]} onClick={() => nav(`/playlist/${list.id}`)} />)}
          </ScrollRail>
        </section>
      )}

      {hasYouTubeKey && (
        <section className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">DISCOVER</p><h2>Trending music</h2></div></div>
          {generated.loading ? <Skeleton /> :
            <><ScrollRail className="home-rail" label="Trending music">{trendingTracks.slice(0, trendingLimit).map((song, index) => (
              <Card key={song.id} song={song} title={song.title} sub={song.artist}
                onClick={() => playQueue(trendingTracks, index, { id: "trending", name: "Trending music" })} />
            ))}</ScrollRail>{trendingLimit < trendingTracks.length && <button className="pill ghost" onClick={() => setTrendingLimit((limit) => limit + 10)}>View more</button>}</>}
        </section>
      )}

      <section className="home-section">
        <div className="home-section-head"><div><h2>Your own files</h2><p className="muted small">Local files stay in this browser session.</p></div></div>
        <AddFilesButton>Add from device</AddFilesButton>
      </section>
    </div>
  );
}

export function RecommendedPlaylistView() {
  const { state } = useLocation();
  const { current, playing, source, toggle, playQueue } = usePlayer();
  if (!isRecommendation(state)) {
    return <div className="view"><div className="empty">This recommendation is unavailable. <Link to="/">Return to Home</Link></div></div>;
  }
  const { id, name, songs } = state;
  const here = source.id === id && !!current;
  const total = songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  return (
    <div className="view">
      <div className="hero">
        <Art song={songs[0]} big className="hero-art" />
        <div className="hero-text">
          <span className="eyebrow">Recommended playlist</span>
          <h1>{name}</h1>
          <p className="muted">{songs.length} songs{total ? ` · ${Math.round(total / 60)} min` : ""}</p>
        </div>
      </div>
      <div className="actions">
        <button className="pill big" onClick={() => { if (here) toggle(); else playQueue(songs, 0, { id, name }); }}>
          {here && playing ? <><PauseIcon /> Pause</> : <><PlayIcon /> Play all</>}
        </button>
        <SaveRecommendation {...state} />
      </div>
      <TrackList songs={songs} source={{ id, name }} />
    </div>
  );
}

/* ---------- Search ---------- */
const SEARCH_RESULTS_PER_BATCH = 7;

function SearchResults({ query }: { query: string }) {
  const [songs, setSongs] = useState<Song[]>([]);
  const [visibleCount, setVisibleCount] = useState(SEARCH_RESULTS_PER_BATCH);
  const [nextPage, setNextPage] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    searchSongsPage(query).then((page) => {
      if (active.current) { setSongs(page.songs); setNextPage(page.nextPageToken); setLoading(false); }
    }).catch((reason: unknown) => {
      if (active.current) { setError(reason instanceof Error ? reason.message : "Couldn't load search results."); setLoading(false); }
    });
    return () => { active.current = false; };
  }, [query, retry]);

  const more = async () => {
    if (visibleCount < ordered.length) {
      setVisibleCount((count) => Math.min(count + SEARCH_RESULTS_PER_BATCH, ordered.length));
      return;
    }
    if (!nextPage || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await searchSongsPage(query, nextPage);
      if (active.current) {
        const combined = uniqueSearchSongs([...songs, ...page.songs]);
        setSongs(combined);
        setVisibleCount((count) => Math.min(count + SEARCH_RESULTS_PER_BATCH, combined.length));
        setNextPage(page.nextPageToken);
      }
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : "Couldn't load more results.");
    } finally {
      if (active.current) setLoading(false);
    }
  };
  const ordered = longSongsLast(songs);
  const hasMore = visibleCount < ordered.length || !!nextPage;
  return (
    <>
      {songs.length > 0 && <TrackList songs={ordered.slice(0, visibleCount)} source={{ id: `search:${query}`, name: `Search “${query}”` }} />}
      {loading && <Skeleton />}
      {error && <div className="notice error">{error}</div>}
      {error && !songs.length && <button className="pill ghost" onClick={() => {
        setError(""); setLoading(true); setRetry((value) => value + 1);
      }}>Try again</button>}
      {!loading && !error && !songs.length && <div className="empty">No songs found. Try another search.</div>}
      {hasMore && <button className="pill ghost" disabled={loading} onClick={more}>View more</button>}
    </>
  );
}

export function SearchView() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const isDesktop = useIsDesktop();
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]); // eslint-disable-line react-hooks/set-state-in-effect

  const submit = () => { setParams(text.trim() ? { q: text.trim() } : {}); };

  return (
    <div className="view">
      {!isDesktop && (
        <SearchBox value={text} onChange={setText} onSubmit={submit} />
      )}
      <header className="view-head"><h1>{q ? `Results for “${q}”` : "Search"}</h1></header>
      {!hasYouTubeKey ? <KeyMissing /> : !q ? (
        <div className="empty">Search songs, artists or albums.</div>
      ) : <SearchResults key={q} query={q} />}
    </div>
  );
}

/* ---------- Library ---------- */
export function LibraryView() {
  const { user } = useAuth();
  const { liked, playlists, local, createPlaylist } = useLibrary();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const { playQueue } = usePlayer();

  return (
    <div className="view">
      <header className="view-head"><h1>Your library</h1></header>
      {!user ? (
        <div className="notice">
          <b>Log in to save music.</b>
          <p>Your liked songs and playlists live in your account, on every device.</p>
          <div className="row"><Link className="pill" to="/login">Log in</Link><Link className="pill ghost" to="/signup">Sign up</Link></div>
        </div>
      ) : (
        <section>
          <div className="row between">
            <h2>Playlists</h2>
            <button className="pill ghost" onClick={() => setCreating((c) => !c)}>New playlist</button>
          </div>
          {creating && (
            <form className="inline-form" onSubmit={async (e) => {
              e.preventDefault();
              const id = await createPlaylist(name);
              if (id) { setName(""); setCreating(false); nav(`/playlist/${id}`); }
            }}>
              <input autoFocus placeholder="Playlist name" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="pill" type="submit">Create</button>
            </form>
          )}
          <div className="cards">
            <Card title="Liked songs" sub={`${liked?.songs.length ?? 0} songs`} song={liked?.songs[0]} onClick={() => nav("/playlist/liked")} />
            {playlists.map((l) => (
              <Card key={l.id} title={l.name} sub={`${l.songs.length} songs`} song={l.songs[0]} onClick={() => nav(`/playlist/${l.id}`)} />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="row between"><h2>On this device</h2><AddFilesButton>Add files</AddFilesButton></div>
        <TrackList songs={local} source={LOCAL_SOURCE} empty="Songs you add from this device appear here." />
        {local.length > 0 && <button className="pill" onClick={() => playQueue(local, 0, LOCAL_SOURCE)}><PlayIcon /> Play all</button>}
      </section>
    </div>
  );
}

/* ---------- Playlist / Liked songs ---------- */
export function PlaylistView() {
  const { id = "" } = useParams();
  const { lists, liked, deletePlaylist, removeFromPlaylist } = useLibrary();
  const { user } = useAuth();
  const { current, playing, source, toggle, playQueue, shuffle, toggleShuffle } = usePlayer();
  const nav = useNavigate();

  const list = id === "liked" ? liked : lists.find((l) => l.id === id);
  if (!user) return <div className="view"><div className="empty">Log in to see your playlists.</div></div>;
  if (!list) return <div className="view"><header className="view-head"><h1>{id === "liked" ? "Liked songs" : "Playlist"}</h1></header><div className="empty">{id === "liked" ? "Tap the heart on any song to save it here." : "Playlist not found."}</div></div>;

  const sid = `playlist:${list.id}`;
  const here = source.id === sid && !!current;
  const total = list.songs.reduce((n, s) => n + (s.duration ?? 0), 0);
  const play = () => { if (here) toggle(); else playQueue(list.songs, 0, { id: sid, name: list.name }); };
  const shuffleAll = () => {
    if (!list.songs.length) return;
    if (!shuffle) toggleShuffle();
    playQueue(list.songs, Math.floor(Math.random() * list.songs.length), { id: sid, name: list.name });
  };

  return (
    <div className="view">
      <div className="hero">
        {list.kind === "liked" ? <div className="art hero-art liked"><HeartIcon /></div> : <Art song={list.songs[0]} big className="hero-art" />}
        <div className="hero-text">
          <span className="eyebrow">{list.kind === "liked" ? "Your collection" : "Personal playlist"}</span>
          <h1>{list.name}</h1>
          <p className="muted">{list.songs.length} songs{total ? ` · ${Math.round(total / 60)} min` : ""}</p>
        </div>
      </div>
      <div className="actions">
        <button className="pill big" onClick={play} disabled={!list.songs.length}>
          {here && playing ? <><PauseIcon /> Pause</> : <><PlayIcon /> Play</>}
        </button>
        <button className="icon-btn round" aria-label="Shuffle play" onClick={shuffleAll}><ShuffleIcon /></button>
        {list.kind !== "liked" && (
          <button className="icon-btn round" aria-label="Delete playlist"
            onClick={async () => { if (confirm(`Delete “${list.name}”?`)) { await deletePlaylist(list.id); nav("/library"); } }}>
            <TrashIcon />
          </button>
        )}
      </div>
      <TrackList
        songs={list.songs} source={{ id: sid, name: list.name }}
        onRemove={(s) => removeFromPlaylist(list.id, s.id)}
        empty={list.kind === "liked" ? "Tap the heart on any song to save it here." : "Empty playlist. Use “···” on a song to add it here."}
      />
    </div>
  );
}

/* ---------- Account ---------- */
const qualityCards: Record<StreamQuality, { label: string; description: string }> = {
  auto: { label: "Auto", description: "Adapts to your connection" },
  low: { label: "Low", description: "Saves data" },
  medium: { label: "Medium", description: "Balanced" },
  high: { label: "High", description: "Best sound" },
};

export function AccountView() {
  const { user, logout } = useAuth();
  const { lists } = useLibrary();
  const {
    current, audioPreset, balance, playbackSpeed, enhancementEnabled, autoplay, streamQuality,
    setAudioPreset, setBalance, setPlaybackSpeed, setEnhancementEnabled, toggleAutoplay,
  } = usePlayer();
  const presets: { id: "flat" | "bass" | "vocal" | "treble"; label: string; description: string }[] = [
    { id: "flat", label: "Natural", description: "Balanced" },
    { id: "bass", label: "Deep bass", description: "Warm, powerful low end" },
    { id: "vocal", label: "Vocal", description: "Smooth voice clarity" },
    { id: "treble", label: "Bright", description: "Detailed highs" },
  ];
  const localEnhancementAvailable = current?.source !== "youtube";
  return (
    <div className="view narrow">
      <header className="view-head"><h1>Account</h1></header>
      {user ? (
        <div className="notice">
          <b>{user.displayName || "Signed in"}</b>
          <p>{user.email}</p>
          <p className="muted">{lists.reduce((n, l) => n + l.songs.length, 0)} saved songs across {lists.length} lists</p>
          <div className="row"><button className="pill ghost" onClick={logout}>Log out</button></div>
        </div>
      ) : (
        <div className="notice">
          <b>You’re browsing as a guest.</b>
          <p>Log in to save songs and playlists to your account.</p>
          <div className="row"><Link className="pill" to="/login">Log in</Link><Link className="pill ghost" to="/signup">Sign up</Link></div>
        </div>
      )}
      {user && <AccountSettings />}
      <details className="settings-accordion audio-accordion" open>
        <summary>Playback and audio</summary>
        <div className="settings-content">
      <section className="audio-settings">
        <div className="settings-heading">
          <div>
            <h2>Autoplay next song</h2>
            <p className="muted small">When off, playback stops at the end of each song. Shuffle only changes the order.</p>
          </div>
          <button className={`switch ${autoplay ? "on" : ""}`} role="switch" aria-checked={autoplay}
            aria-label="Autoplay next song" onClick={toggleAutoplay}><span /></button>
        </div>
      </section>
      <section className="audio-settings">
        <h2 id="stream-quality-heading">Streaming quality</h2>
        <p>Streaming quality controls are temporarily unavailable. YouTube controls quality automatically in the embedded player.</p>
        <div className="preset-grid" role="radiogroup" aria-labelledby="stream-quality-heading">
          {STREAM_QUALITIES.map((quality) => (
            <button type="button" key={quality}
              className={`preset-card ${streamQuality === quality ? "active" : ""}`}
              role="radio" aria-checked={streamQuality === quality}
              disabled
            >
              <b>{qualityCards[quality].label}</b>
              <span>{qualityCards[quality].description}</span>
            </button>
          ))}
        </div>
        <p className="muted small">Your saved preference is shown, but does not control streamed quality.</p>
      </section>
      <section className="audio-settings">
        <p className="muted small">EQ and balance work with files added from your device, not streamed songs.</p>
        <div className="settings-heading">
          <div>
            <p className="eyebrow">Enhance</p>
            <h2>Audio experience</h2>
          </div>
          <div className="row">
            <button
              className={`switch ${enhancementEnabled ? "on" : ""}`}
              role="switch"
              aria-checked={enhancementEnabled}
              aria-label="Enable audio enhancement"
              disabled={!localEnhancementAvailable}
              onClick={() => setEnhancementEnabled(!enhancementEnabled)}
            ><span /></button>
            <button className="pill ghost" onClick={() => {
              setAudioPreset("flat");
              setBalance(0);
              setPlaybackSpeed(1);
              setEnhancementEnabled(true);
            }}>Reset</button>
          </div>
        </div>

        <div className="preset-grid" role="radiogroup" aria-label="Audio enhancement preset">
          {presets.map((preset) => (
            <button
              key={preset.id}
              className={`preset-card ${audioPreset === preset.id ? "active" : ""}`}
              role="radio"
              aria-checked={audioPreset === preset.id}
              disabled={!enhancementEnabled || !localEnhancementAvailable}
              onClick={() => setAudioPreset(preset.id)}
            >
              <b>{preset.label}</b>
              <span>{preset.description}</span>
            </button>
          ))}
        </div>

        <div className="setting-row">
          <div className="setting-label"><b>Left / right balance</b><span>{balance === 0 ? "Center" : `${Math.abs(Math.round(balance * 100))}% ${balance < 0 ? "Left" : "Right"}`}</span></div>
          <input
            type="range" className="range" min="-1" max="1" step="0.05" value={balance}
            aria-label="Left and right audio balance"
            style={{ "--pct": `${((balance + 1) / 2) * 100}%` } as CSSProperties}
            disabled={!enhancementEnabled || !localEnhancementAvailable}
            onChange={(e) => setBalance(Number(e.target.value))}
          />
        </div>

        <div className="setting-row">
          <div className="setting-label"><b>Playback speed</b><span>{playbackSpeed.toFixed(2)}×</span></div>
          <input
            type="range" className="range" min="0.75" max="1.25" step="0.05" value={playbackSpeed}
            aria-label="Playback speed"
            style={{ "--pct": `${((playbackSpeed - 0.75) / 0.5) * 100}%` } as CSSProperties}
            onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
          />
        </div>
        <p className="muted small">
          {current?.source === "youtube"
            ? "Streamed playback cannot be processed by the equalizer. Add an audio file from your device to use these controls."
            : "Presets and balance apply in real time to audio files played from this device."}
        </p>
      </section>
        </div>
      </details>
      <div className="row links"><Link to="/about">About</Link><Link to="/help">Help</Link></div>
    </div>
  );
}


