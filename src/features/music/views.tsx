import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { useLibrary } from "@/features/library";
import { STREAM_QUALITIES, usePlayer } from "@/features/player";
import type { StreamQuality } from "@/features/player";
import { useIsDesktop } from "@/shared/hooks";
import { localDay, useListening } from "@/features/history";
import { hasYouTubeKey, searchSongs, searchSongsPage, trendingSongs, uniqueSearchSongs } from "@/features/music/youtube";
import { longSongsLast, personalizedPlaylists, pickPlaylists, recommendationQueries, shortSongs, uniqueSongs } from "@/features/music/dailyMix";
import { SearchBox } from "@/features/music/SearchBox";
import { ScrollRail } from "@/features/music/ScrollRail";
import type { Song } from "@/shared/types";
import { Art, Card, TrackList } from "@/features/music/parts";
import { HeartIcon, PauseIcon, PlayIcon, PlusIcon, ShuffleIcon, TrashIcon, UploadIcon } from "@/shared/icons";
import { usePreferencesOptional } from "@/features/preferences";

const LOCAL_SOURCE = { id: "local", name: "On this device" };

/* ---------- small helpers ---------- */
function useSongs(load: () => Promise<Song[]>, deps: unknown[]) {
  const [state, setState] = useState<{ songs: Song[]; loading: boolean; error: string }>({ songs: [], loading: true, error: "" });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: "" })); // eslint-disable-line react-hooks/set-state-in-effect
    load()
      .then((songs) => live && setState({ songs, loading: false, error: "" }))
      .catch((e: Error) => live && setState({ songs: [], loading: false, error: e.message }));
    return () => { live = false; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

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

interface Recommendation {
  id: string;
  name: string;
  songs: Song[];
}

function isRecommendation(value: unknown): value is Recommendation {
  if (!value || typeof value !== "object" || !("id" in value) || !("name" in value) || !("songs" in value)) return false;
  return typeof value.id === "string" && typeof value.name === "string" &&
    Array.isArray(value.songs) && value.songs.length > 0 && value.songs.every((song: unknown) =>
      !!song && typeof song === "object" && "id" in song && typeof song.id === "string" &&
      "title" in song && typeof song.title === "string" && "artist" in song && typeof song.artist === "string" &&
      "source" in song && song.source === "youtube" && "videoId" in song && typeof song.videoId === "string" &&
      (!("duration" in song) || song.duration === undefined || typeof song.duration === "number"));
}

function SaveRecommendation({ name, songs }: Recommendation) {
  const { savePlaylist } = useLibrary();
  const [saving, setSaving] = useState(false);
  return (
    <button className="icon-btn round" aria-label={`Add ${name} to your playlists`}
      title={saving ? "Saving..." : "Add to your playlists"} disabled={saving} onClick={async () => {
        setSaving(true);
        try { await savePlaylist(name, songs); } finally { setSaving(false); }
      }}><PlusIcon /></button>
  );
}

export function RecommendedPlaylist({ name, songs, id }: Recommendation) {
  const { playQueue } = usePlayer();
  const recommendation = { name, songs, id };
  return (
    <div className="recommended-playlist">
      <Link className="home-pick" to="/recommended-playlist" state={recommendation}>
        <Art song={songs[0]} /><span className="txt"><b>{name}</b><span>{songs.length} songs</span></span>
      </Link>
      <div className="recommendation-actions">
        <button className="play-btn sm" aria-label={`Play ${name}`} onClick={() => playQueue(songs, 0, { id, name })}><PlayIcon /></button>
        <SaveRecommendation {...recommendation} />
      </div>
    </div>
  );
}

export function HistoryList({ songs, day }: { songs: Song[]; day: string }) {
  const [limit, setLimit] = useState(5);
  return (
    <>
      <div className="history-scroll" role="region" aria-label="Listening history" tabIndex={0}>
        <TrackList songs={songs.slice(0, limit)} source={{ id: `history:${day}`, name: `Listening history · ${day}` }} empty="No qualifying listens on this day yet." />
      </div>
      {limit < songs.length && <button className="pill ghost history-more" onClick={() => setLimit((value) => value + 5)}>View more</button>}
    </>
  );
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Still up?" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

/* ---------- Home ---------- */
export function HomeView() {
  const { user } = useAuth();
  const { playlists, liked, libraryLoaded, librarySynced, libraryError, retryLibrary } = useLibrary();
  const { uid, history, mixes, searches, historyLoaded, mixesLoaded, searchesLoaded, historySynced, mixesSynced, searchesSynced, error: historyError, saveMix, retryListening } = useListening();
  const { playQueue } = usePlayer();
  const nav = useNavigate();
  const first = user?.displayName?.split(" ")[0];
  const [today, setToday] = useState(() => localDay(new Date()));
  const trending = useSongs(() => (hasYouTubeKey ? trendingSongs() : Promise.resolve([])), [today]);
  const [trendingLimit, setTrendingLimit] = useState(10);
  const [retry, setRetry] = useState(0);
  const [generationError, setGenerationError] = useState({ key: "", message: "" });
  const [listeningRetry, setListeningRetry] = useState<{ uid: string; error: string; minimumElapsed: boolean } | null>(null);
  const pendingMix = useRef<{ key: string; promise: Promise<void> } | null>(null);

  useEffect(() => {
    if (!listeningRetry || listeningRetry.minimumElapsed || listeningRetry.uid !== uid) return;
    const timer = window.setTimeout(() => {
      setListeningRetry((current) => current === listeningRetry ? { ...current, minimumElapsed: true } : current);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [listeningRetry, uid]);

  useEffect(() => {
    let activeDay = localDay(new Date());
    const updateDay = () => {
      const next = localDay(new Date());
      if (next === activeDay) return;
      activeDay = next;
      setToday(next);
    };
    const timer = window.setInterval(updateDay, 60_000);
    window.addEventListener("focus", updateDay);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", updateDay); };
  }, []);

  const todayMix = mixes.find((mix) => mix.day === today);
  const queries = useMemo(() => {
    const current = recommendationQueries(today, history, liked?.songs ?? [],
      playlists.flatMap((playlist) => playlist.songs), searches);
    return current.length ? current : (todayMix?.basedOn ?? []).filter((name) => name.trim()).slice(0, 5);
  }, [today, history, liked, playlists, searches, todayMix]);
  const readyForMix = historySynced && mixesSynced && searchesSynced && librarySynced && !historyError && !libraryError;
  useEffect(() => {
    const key = `${uid}:${today}:${retry}`;
    if (!uid || !hasYouTubeKey || !readyForMix || todayMix?.playlists || !queries.length || generationError.key === key) return;
    if (pendingMix.current?.key !== key) {
      const promise = Promise.all(queries.map((query) => searchSongs(`${query} music`)))
        .then(async (groups) => {
          const recommendations = personalizedPlaylists(today, queries, groups, history);
          if (recommendations.length !== 5) throw new Error("Not enough distinct short songs found for five playlists. Listen, like or search for more music, then try again.");
          await saveMix({
            day: today, songs: recommendations[0].songs, basedOn: queries, playlists: recommendations,
          });
        });
      pendingMix.current = { key, promise };
    }
    let active = true;
    const pending = pendingMix.current;
    pending.promise.catch((error: unknown) => {
      console.error("Could not generate daily mix:", error);
      if (active) setGenerationError({ key, message: error instanceof Error ? error.message : "Couldn't generate your mix." });
    }).finally(() => {
      if (pendingMix.current === pending) pendingMix.current = null;
    });
    return () => { active = false; };
  }, [uid, today, retry, readyForMix, todayMix, queries, history, saveMix, generationError.key]);

  const day = today;
  const mix = mixes.find((item) => item.day === day);
  const listened = uniqueSongs(history.filter((entry) => entry.day === day).map((entry) => entry.song));
  const mixSource = { id: `daily:${day}`, name: `Daily mix · ${day}` };
  const mixSongs = shortSongs(mix?.songs ?? []).slice(0, 10);
  const mixError = day === today && generationError.key === `${uid}:${today}:${retry}` ? generationError.message : "";
  const retryingListening = !!listeningRetry && listeningRetry.uid === uid &&
    (!listeningRetry.minimumElapsed || (!historyError && (!historyLoaded || !mixesLoaded || !searchesLoaded)));
  const displayedHistoryError = retryingListening ? listeningRetry.error : historyError;
  const waitingForMix = day === today && !!uid && hasYouTubeKey && readyForMix && !todayMix?.playlists && queries.length > 0 && !mixError;
  const fallback = day === today && !mix && !queries.length && !displayedHistoryError && !libraryError && (!uid || readyForMix);
  const picks = pickPlaylists([...mixSongs, ...(day === today ? trending.songs : [])], day);
  const trendingTracks = longSongsLast(trending.songs);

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
      {user && !displayedHistoryError && !libraryError && historyLoaded && mixesLoaded && searchesLoaded && libraryLoaded && !readyForMix &&
        <div className="notice">Showing cached data. Connect to sync your activity and generate a daily mix.</div>}

      {hasYouTubeKey && (
        <section className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">{day === today ? "TODAY" : day}</p><h2>Top picks for the day</h2></div></div>
          {mixError && <div className="notice error"><span>{mixError}</span><button className="pill ghost" onClick={() => setRetry((value) => value + 1)}>Try again</button></div>}
          {user && !displayedHistoryError && !libraryError && (!historyLoaded || !mixesLoaded || !searchesLoaded || !libraryLoaded || waitingForMix) ? <Skeleton /> :
            day === today && trending.loading ? <Skeleton /> :
            day === today && trending.error && !picks.length ? <div className="notice error">{trending.error}</div> :
            picks.length ? <ScrollRail className="recommendations-rail" label="Top picks for the day">
              {picks.map((songs, index) => <RecommendedPlaylist key={index} songs={songs} name={`Daily picks ${index + 1} · ${day}`} id={`picks:${day}:${index}`} />)}
            </ScrollRail> : <p className="empty">Not enough songs under 10 minutes are available for these playlists.</p>}
          {fallback && !trending.loading && <p className="muted small home-hint">{user
            ? "Trending picks for now. Listen, like, search or save songs to start your daily mix."
            : "Trending picks for now. Sign in to create your daily mix."}</p>}
        </section>
      )}

      {user && (
        <section className="home-section">
          <div className="home-section-head">
            <div><p className="eyebrow">YOUR DAILY MIXES</p><h2>{first ? `Made for ${first}` : "Made for you"}</h2>
              <p className="muted small">Playlists inspired by your listening, likes, playlists and searches.</p></div>
          </div>
          {!displayedHistoryError && !libraryError && (!historyLoaded || !mixesLoaded || !searchesLoaded || !libraryLoaded || waitingForMix) ? <Skeleton /> :
            mix?.playlists ? <ScrollRail className="recommendations-rail" label="Made for you">{mix.playlists.map((playlist, index) =>
              <RecommendedPlaylist key={index} name={playlist.name} songs={playlist.songs} id={`${mixSource.id}:${index}`} />)}</ScrollRail> :
            mix && mixSongs.length >= 10 ? <ScrollRail className="recommendations-rail" label="Made for you"><RecommendedPlaylist name={`Made for you · ${day}`} songs={mixSongs} id={mixSource.id} /></ScrollRail> :
            mix ? <p className="empty">Not enough songs under 10 minutes are available for this mix.</p> :
            <p className="empty">{mixError ? "Your mix could not be generated." : displayedHistoryError || libraryError
              ? "Your activity is unavailable. Try again above."
              : day === today ? "Listen, like, search or save songs to create your first mix." : "No mix was generated on this day."}</p>}
        </section>
      )}

      {user && (
        <section className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">YOUR HISTORY</p><h2>Listened {day === today ? "today" : `on ${day}`}</h2></div></div>
          {historyLoaded ? <HistoryList key={day} songs={listened} day={day} /> : !displayedHistoryError && <Skeleton />}
        </section>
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
          {trending.loading ? <Skeleton /> : trending.error ? <div className="notice error">{trending.error}</div> :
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
function SearchResults({ query }: { query: string }) {
  const [songs, setSongs] = useState<Song[]>([]);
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
    if (!nextPage || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await searchSongsPage(query, nextPage);
      if (active.current) {
        setSongs((previous) => uniqueSearchSongs([...previous, ...page.songs]));
        setNextPage(page.nextPageToken);
      }
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : "Couldn't load more results.");
    } finally {
      if (active.current) setLoading(false);
    }
  };
  const ordered = longSongsLast(songs);
  return (
    <>
      {songs.length > 0 && <TrackList songs={ordered} source={{ id: `search:${query}`, name: `Search “${query}”` }} />}
      {loading && <Skeleton />}
      {error && <div className="notice error">{error}</div>}
      {error && !songs.length && <button className="pill ghost" onClick={() => {
        setError(""); setLoading(true); setRetry((value) => value + 1);
      }}>Try again</button>}
      {!loading && !error && !songs.length && <div className="empty">No songs found. Try another search.</div>}
      {nextPage && <button className="pill ghost" disabled={loading} onClick={more}>View more</button>}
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
  const preferenceValue = usePreferencesOptional();
  const preferences = preferenceValue?.preferences;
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
      {user && (
        <section className="settings-accordion">
          <Link className="settings-row" to="/onboarding/language">
            <span><b>Languages</b><small>{preferences?.languages.join(", ") || "Choose languages"}</small></span>
          </Link>
          <Link className="settings-row" to="/onboarding/singers?section=singers">
            <span><b>Favourite singers</b><small>{preferences?.singers.length ?? 0} / 5 singers</small></span>
          </Link>
        </section>
      )}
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
      <div className="row links"><Link to="/about">About</Link><Link to="/help">Help</Link></div>
    </div>
  );
}


