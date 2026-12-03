import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { useLibrary } from "@/features/library";
import { usePlayer } from "@/features/player";
import { useIsDesktop } from "@/shared/hooks";
import { Art, LikeButton, SeekBar, SongSheet, VolumeSlider } from "@/features/music/parts";
import {
  ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, CompassIcon, HeadphonesIcon, HeartIcon, HomeIcon, LibraryIcon,
  MoreIcon, NextIcon, PauseIcon, PlayIcon, PlusIcon, PrevIcon, QueueIcon, RepeatIcon, SearchIcon, ShareIcon,
  ShuffleIcon, UserIcon, VolumeIcon,
} from "@/shared/icons";

/* ================= shared player pieces ================= */
function PlayPause({ size = "" }: { size?: string }) {
  const { playing, buffering, toggle, current } = usePlayer();
  return (
    <button className={`play-btn ${size} ${buffering && playing ? "busy" : ""}`} onClick={toggle} disabled={!current}
      aria-label={playing ? "Pause" : "Play"}>
      {playing ? <PauseIcon /> : <PlayIcon />}
    </button>
  );
}

function Transport({ size = "" }: { size?: string }) {
  const { shuffle, repeat, toggleShuffle, cycleRepeat, next, prev, current } = usePlayer();
  return (
    <div className="transport">
      <button className={`icon-btn ${shuffle ? "active" : ""}`} aria-label="Shuffle" aria-pressed={shuffle} onClick={toggleShuffle}><ShuffleIcon /></button>
      <button className="icon-btn" aria-label="Previous" onClick={prev} disabled={!current}><PrevIcon /></button>
      <PlayPause size={size} />
      <button className="icon-btn" aria-label="Next" onClick={next} disabled={!current}><NextIcon /></button>
      <button className={`icon-btn ${repeat !== "off" ? "active" : ""} rep-${repeat}`} aria-label={`Repeat: ${repeat}`} onClick={cycleRepeat}><RepeatIcon /></button>
    </div>
  );
}

function UpNext({ compact }: { compact?: boolean }) {
  const { queue, index, jumpTo, removeFromQueue } = usePlayer();
  const upcoming = queue.slice(index + 1);
  return (
    <div className={`upnext ${compact ? "compact" : ""}`}>
      <div className="upnext-head"><h3>Up next</h3><span className="muted">{upcoming.length ? `${upcoming.length} in queue` : ""}</span></div>
      {upcoming.length === 0 && <p className="muted small">Nothing queued. Use “···” on a song to add it.</p>}
      {upcoming.map((s, i) => (
        <div key={`${s.id}-${i}`} className="up-row" onClick={() => jumpTo(index + 1 + i)}>
          <Art song={s} />
          <span className="txt"><b>{s.title}</b><span>{s.artist}</span></span>
          <button className="icon-btn" aria-label={`Remove ${s.title} from queue`}
            onClick={(e) => { e.stopPropagation(); removeFromQueue(index + 1 + i); }}><CloseIcon /></button>
        </div>
      ))}
    </div>
  );
}

function TrackHeading() {
  const { current } = usePlayer();
  const [menu, setMenu] = useState(false);
  if (!current) return null;
  return (
    <div className="np-title">
      <div className="grow"><h2>{current.title}</h2><p>{current.artist}</p></div>
      <LikeButton song={current} className="big-like" />
      <button className="icon-btn" aria-label="More options" onClick={() => setMenu(true)}><MoreIcon /></button>
      {menu && <SongSheet song={current} onClose={() => setMenu(false)} />}
    </div>
  );
}

/* ================= DESKTOP ================= */
function Sidebar() {
  const { playlists, liked } = useLibrary();
  const { createPlaylist } = useLibrary();
  const nav = useNavigate();
  const link = ({ isActive }: { isActive: boolean }) => `side-link ${isActive ? "active" : ""}`;
  return (
    <aside className="sidebar">
      <div className="logo"><b>Music Player</b><span>YOUR DAILY ESCAPE</span></div>
      <nav>
        <NavLink to="/" end className={link}><HomeIcon /> Home</NavLink>
        <NavLink to="/search" className={link}><SearchIcon /> Search</NavLink>
        <NavLink to="/library" className={link}><CompassIcon /> Library</NavLink>
      </nav>
      <div className="side-label"><span>YOUR LIBRARY</span>
        <button className="icon-btn" aria-label="New playlist" onClick={async () => {
          const name = prompt("Playlist name");
          if (name) { const id = await createPlaylist(name); if (id) nav(`/playlist/${id}`); }
        }}><PlusIcon /></button>
      </div>
      <nav>
        <NavLink to="/playlist/liked" className={link}><HeartIcon /> Liked songs</NavLink>
      </nav>
      <div className="side-label"><span>PLAYLISTS</span></div>
      <nav className="side-lists">
        {playlists.map((l) => (
          <NavLink key={l.id} to={`/playlist/${l.id}`} className={({ isActive }) => `side-pl ${isActive ? "active" : ""}`}>
            <Art song={l.songs[0]} />
            <span className="txt"><b>{l.name}</b><span>{l.songs.length} songs</span></span>
          </NavLink>
        ))}
        {!liked && playlists.length === 0 && <p className="muted small pad">Playlists you create show up here.</p>}
      </nav>
      <div className="side-card"><HeadphonesIcon /><b>A little space for you.</b><span>Press play. Tune out.</span></div>
    </aside>
  );
}

function Topbar() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => { e.preventDefault(); if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`); };
  const initial = (user?.displayName || user?.email || "").charAt(0).toUpperCase();
  return (
    <div className="topbar">
      <button className="icon-btn" aria-label="Back" onClick={() => nav(-1)}><ChevronLeftIcon /></button>
      <button className="icon-btn" aria-label="Forward" onClick={() => nav(1)}><ChevronRightIcon /></button>
      <form className="searchbox" onSubmit={submit} role="search">
        <SearchIcon />
        <input type="search" placeholder="What do you want to listen to?" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <button className="avatar" aria-label="Account" onClick={() => nav("/account")}>{initial || <UserIcon />}</button>
    </div>
  );
}

function NowPlayingPanel({ onClose }: { onClose: () => void }) {
  const { current } = usePlayer();
  return (
    <aside className="np-panel">
      <div className="np-head"><span>Now playing</span><button className="icon-btn" aria-label="Close panel" onClick={onClose}><CloseIcon /></button></div>
      {current ? (
        <>
          <Art song={current} big className="np-art" />
          <TrackHeading />
          <UpNext compact />
        </>
      ) : <p className="muted pad">Pick a song to start listening.</p>}
    </aside>
  );
}

function PlayerBar({ panelOpen, togglePanel }: { panelOpen: boolean; togglePanel: () => void }) {
  const { current } = usePlayer();
  return (
    <footer className="player-bar">
      <div className="pb-left">
        {current && <><Art song={current} /><span className="txt"><b>{current.title}</b><span>{current.artist}</span></span><LikeButton song={current} /></>}
      </div>
      <div className="pb-center"><Transport /><SeekBar /></div>
      <div className="pb-right">
        <button className={`icon-btn ${panelOpen ? "active" : ""}`} aria-label="Toggle now playing panel" onClick={togglePanel}><QueueIcon /></button>
        <VolumeIcon /><VolumeSlider />
      </div>
    </footer>
  );
}

function DesktopShell({ children }: { children: ReactNode }) {
  const [panel, setPanel] = useState(true);
  return (
    <div className={`d-app ${panel ? "with-panel" : ""}`}>
      <Sidebar />
      <main className="d-main"><Topbar /><div className="d-scroll">{children}</div></main>
      {panel && <NowPlayingPanel onClose={() => setPanel(false)} />}
      <PlayerBar panelOpen={panel} togglePanel={() => setPanel((p) => !p)} />
    </div>
  );
}

/* ================= MOBILE ================= */
function FullPlayer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { current } = usePlayer();
  const share = async () => {
    if (!current?.videoId) return;
    const url = `https://music.youtube.com/watch?v=${current.videoId}`;
    try { if (navigator.share) await navigator.share({ title: current.title, text: current.artist, url }); else await navigator.clipboard.writeText(url); } catch { /* cancelled */ }
  };
  return (
    <section className={`full-player ${open ? "open" : ""}`} aria-hidden={!open} inert={!open}>
      <header className="fp-head">
        <button className="icon-btn" aria-label="Minimise player" onClick={onClose}><ChevronDownIcon /></button>
        <div className="grow"><b>Now playing</b></div>
        <span className="icon-btn" />
      </header>
      <div className="fp-body">
        {current ? <Art song={current} big className="fp-art" /> : <div className="art fp-art"><HeadphonesIcon /></div>}
        <TrackHeading />
        <SeekBar />
        <Transport size="xl" />
        <div className="fp-foot">
          <button className="icon-btn" aria-label="Share" onClick={share}><ShareIcon /></button>
        </div>
        <UpNext />
      </div>
    </section>
  );
}

function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const { current, time, duration } = usePlayer();
  if (!current) return null;
  return (
    <div className="mini" onClick={onOpen} role="button" tabIndex={0} aria-label="Open player"
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>
      <Art song={current} />
      <span className="txt"><b>{current.title}</b><span>{current.artist}</span></span>
      <span onClick={(e) => e.stopPropagation()}><LikeButton song={current} /></span>
      <span onClick={(e) => e.stopPropagation()}><PlayPause size="sm" /></span>
      <i className="mini-progress" style={{ width: `${duration ? (time / duration) * 100 : 0}%` }} />
    </div>
  );
}

function MobileShell({ children }: { children: ReactNode }) {
  const [full, setFull] = useState(false);
  const { current } = usePlayer();
  const tab = ({ isActive }: { isActive: boolean }) => `tab ${isActive ? "active" : ""}`;
  return (
    <div className="m-app">
      <main className="m-scroll">{children}</main>
      {current && <MiniPlayer onOpen={() => setFull(true)} />}
      <nav className="tabs">
        <NavLink to="/" end className={tab}><HomeIcon /><span>Home</span></NavLink>
        <NavLink to="/search" className={tab}><SearchIcon /><span>Search</span></NavLink>
        <NavLink to="/library" className={tab}><LibraryIcon /><span>Library</span></NavLink>
        <NavLink to="/account" className={tab}><UserIcon /><span>Account</span></NavLink>
      </nav>
      <FullPlayer open={full} onClose={() => setFull(false)} />
    </div>
  );
}

/** Picks the mobile or desktop layout from the current screen width, live. */
export default function Shell({ children }: { children: ReactNode }) {
  return useIsDesktop() ? <DesktopShell>{children}</DesktopShell> : <MobileShell>{children}</MobileShell>;
}
