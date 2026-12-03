import { useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { useLibrary } from "@/features/library";
import { usePlayer } from "@/features/player";
import { useIsDesktop } from "@/shared/hooks";
import { localDay, useListening } from "@/features/history";
import { hasYouTubeKey, searchSongs, trendingSongs } from "@/features/music/youtube";
import { dailyRecommendations, mixSeeds } from "@/features/music/dailyMix";
import type { Song } from "@/shared/types";
import { Art, Card, TrackList } from "@/features/music/parts";
import { HeartIcon, PauseIcon, PlayIcon, SearchIcon, ShuffleIcon, TrashIcon, UploadIcon } from "@/shared/icons";

const LOCAL_SOURCE = { id: "local", name: "On this device" };

/* ---------- small helpers ---------- */
function useSongs(load: () => Promise<Song[]>, deps: unknown[]) {
  const [state, setState] = useState<{ songs: Song[]; loading: boolean; error: string }>({ songs: [], loading: true, error: "" });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: "" }));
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

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Still up?" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

/* ---------- Home ---------- */
export function HomeView() {
  const { user } = useAuth();
  const { playlists, liked } = useLibrary();
  const { uid, history, mixes, historyLoaded, mixesLoaded, historySynced, mixesSynced, error: historyError, saveMix, retryListening } = useListening();
  const { playQueue } = usePlayer();
  const nav = useNavigate();
  const trending = useSongs(() => (hasYouTubeKey ? trendingSongs() : Promise.resolve([])), []);
  const first = user?.displayName?.split(" ")[0];
  const [today, setToday] = useState(() => localDay(new Date()));
  const [selectedDay, setSelectedDay] = useState(today);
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
      const previous = activeDay;
      activeDay = next;
      setToday(next);
      setSelectedDay((selected) => selected === previous ? next : selected);
    };
    const timer = window.setInterval(updateDay, 60_000);
    window.addEventListener("focus", updateDay);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", updateDay); };
  }, []);

  const todayMix = mixes.find((mix) => mix.day === today);
  useEffect(() => {
    const key = `${uid}:${today}:${retry}`;
    if (!uid || !hasYouTubeKey || !historySynced || !mixesSynced || historyError || todayMix || !history.length || generationError.key === key) return;
    if (pendingMix.current?.key !== key) {
      const seeds = mixSeeds(history);
      const promise = Promise.all(seeds.map((song) => searchSongs(`${song.artist || song.title} music`)))
        .then(async (groups) => {
          const songs = dailyRecommendations(today, groups, history);
          if (!songs.length) throw new Error("No new recommendations found. Try again later.");
          await saveMix({ day: today, songs, basedOn: seeds.map((song) => song.artist || song.title) });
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
  }, [uid, today, retry, historySynced, mixesSynced, historyError, todayMix, history, saveMix, generationError.key]);

  const dates = Array.from(new Set([today, ...mixes.map((mix) => mix.day), ...history.map((entry) => entry.day)])).sort().reverse();
  const day = dates.includes(selectedDay) ? selectedDay : today;
  const mix = mixes.find((item) => item.day === day);
  const listened = history.filter((entry) => entry.day === day).map((entry) => entry.song);
  const mixSource = { id: `daily:${day}`, name: `Daily mix · ${day}` };
  const mixError = day === today && generationError.key === `${uid}:${today}:${retry}` ? generationError.message : "";
  const retryingListening = !!listeningRetry && listeningRetry.uid === uid &&
    (!listeningRetry.minimumElapsed || (!historyError && (!historyLoaded || !mixesLoaded)));
  const displayedHistoryError = retryingListening ? listeningRetry.error : historyError;
  const waitingForMix = day === today && !!uid && hasYouTubeKey && historySynced && mixesSynced && !historyError && !todayMix && history.length > 0 && !mixError;
  const fallback = day === today && !mix && !history.length && !displayedHistoryError;
  const picks = mix ? mix.songs.slice(0, 4) : fallback ? trending.songs.slice(0, 4) : [];

  return (
    <div className="view home-view">
      <header className="home-hero">
        <div>
          <p className="eyebrow">YOUR LISTENING SPACE</p>
          <h1>{greeting()}{first ? `, ${first}` : ""}</h1>
          <p className="muted">A little more of what you love, refreshed every day.</p>
        </div>
        {user && (
          <label className="day-picker">Browse by day
            <select value={day} onChange={(event) => setSelectedDay(event.target.value)}>
              {dates.map((date) => <option key={date} value={date}>{date === today ? `Today · ${date}` : date}</option>)}
            </select>
          </label>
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
      {user && !displayedHistoryError && historyLoaded && mixesLoaded && (!historySynced || !mixesSynced) &&
        <div className="notice">Showing cached listening data. Connect to sync your history and generate a daily mix.</div>}

      {hasYouTubeKey && (
        <section className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">{day === today ? "TODAY" : day}</p><h2>Top picks for the day</h2></div></div>
          {user && !displayedHistoryError && (!historyLoaded || !mixesLoaded || waitingForMix) ? <Skeleton /> :
            mixError ? <div className="notice error"><span>{mixError}</span><button className="pill ghost" onClick={() => setRetry((value) => value + 1)}>Try again</button></div> :
            fallback && trending.loading ? <Skeleton /> :
            fallback && trending.error ? <div className="notice error">{trending.error}</div> :
            picks.length ? <div className="home-picks">
              {picks.map((song, index) => <button key={song.id} className="home-pick" onClick={() => playQueue(mix?.songs ?? trending.songs, index, mix ? mixSource : { id: "trending", name: "Trending music" })}>
                <Art song={song} /><span className="txt"><b>{song.title}</b><span>{song.artist}</span></span><PlayIcon />
              </button>)}
            </div> : <p className="empty">No picks were saved for this day.</p>}
          {fallback && !trending.loading && <p className="muted small home-hint">{user
            ? "Trending picks for now. Listen to a streamed song for 30 seconds to start your daily mix."
            : "Trending picks for now. Sign in and listen to create your daily mix."}</p>}
        </section>
      )}

      {user && (
        <section className="home-section">
          <div className="home-section-head">
            <div><p className="eyebrow">YOUR DAILY MIX</p><h2>{first ? `Made for ${first}` : "Made for you"}</h2>
              <p className="muted small">{mix?.basedOn.length ? `Inspired by ${mix.basedOn.join(" & ")}` : "A new mix based on your listening."}</p></div>
            {mix && mix.songs.length > 0 && <button className="pill" onClick={() => playQueue(mix.songs, 0, mixSource)}><PlayIcon /> Play mix</button>}
          </div>
          {!displayedHistoryError && (!historyLoaded || !mixesLoaded || waitingForMix) ? <Skeleton /> :
            mix ? <div className="home-rail">{mix.songs.map((song, index) => (
              <Card key={song.id} song={song} title={song.title} sub={song.artist} onClick={() => playQueue(mix.songs, index, mixSource)} />
            ))}</div> :
            <p className="empty">{mixError ? "Your mix could not be generated." : day === today ? "Listen to streamed songs to create your first mix." : "No mix was generated on this day."}</p>}
        </section>
      )}

      {user && (
        <section className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">YOUR HISTORY</p><h2>Listened {day === today ? "today" : `on ${day}`}</h2></div></div>
          {historyLoaded ? <TrackList songs={listened} source={{ id: `history:${day}`, name: `Listening history · ${day}` }} empty="No qualifying listens on this day yet." /> : !displayedHistoryError && <Skeleton />}
        </section>
      )}

      {user && (liked || playlists.length > 0) && (
        <section className="home-section">
          <div className="home-section-head"><h2>Your library</h2><Link to="/library">View library</Link></div>
          <div className="home-rail">
            {liked && <Card title="Liked songs" sub={`${liked.songs.length} songs`} song={liked.songs[0]} onClick={() => nav("/playlist/liked")} />}
            {playlists.map((list) => <Card key={list.id} title={list.name} sub={`${list.songs.length} songs`} song={list.songs[0]} onClick={() => nav(`/playlist/${list.id}`)} />)}
          </div>
        </section>
      )}

      {hasYouTubeKey && (
        <section className="home-section">
          <div className="home-section-head"><div><p className="eyebrow">DISCOVER</p><h2>Trending music</h2></div></div>
          {trending.loading ? <Skeleton /> : trending.error ? <div className="notice error">{trending.error}</div> :
            <div className="home-rail">{trending.songs.map((song, index) => (
              <Card key={song.id} song={song} title={song.title} sub={song.artist}
                onClick={() => playQueue(trending.songs, index, { id: "trending", name: "Trending music" })} />
            ))}</div>}
        </section>
      )}

      <section className="home-section">
        <div className="home-section-head"><div><h2>Your own files</h2><p className="muted small">Local files stay in this browser session.</p></div></div>
        <AddFilesButton>Add from device</AddFilesButton>
      </section>
    </div>
  );
}

/* ---------- Search ---------- */
export function SearchView() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const isDesktop = useIsDesktop();
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);

  const res = useSongs(() => (q && hasYouTubeKey ? searchSongs(q) : Promise.resolve([])), [q]);
  const submit = (e: FormEvent) => { e.preventDefault(); setParams(text.trim() ? { q: text.trim() } : {}); };

  return (
    <div className="view">
      {!isDesktop && (
        <form className="searchbox" onSubmit={submit} role="search">
          <SearchIcon />
          <input type="search" placeholder="What do you want to listen to?" value={text} onChange={(e) => setText(e.target.value)} />
        </form>
      )}
      <header className="view-head"><h1>{q ? `Results for “${q}”` : "Search"}</h1></header>
      {!hasYouTubeKey ? <KeyMissing /> : !q ? (
        <div className="empty">Search songs, artists or albums.</div>
      ) : res.loading ? <Skeleton /> : res.error ? (
        <div className="notice error">{res.error}</div>
      ) : (
        <TrackList songs={res.songs} source={{ id: `search:${q}`, name: `Search “${q}”` }} empty="No songs found. Try another search." />
      )}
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
export function AccountView() {
  const { user, logout } = useAuth();
  const { lists } = useLibrary();
  const {
    current, audioPreset, balance, playbackSpeed, enhancementEnabled, autoplay,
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


