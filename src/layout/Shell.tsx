import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { useLibrary } from "@/features/library";
import { usePlayer } from "@/features/player";
import { useIsDesktop } from "@/shared/hooks";
import { useToast } from "@/shared/Toast";
import { Art, LikeButton, SeekBar, SongSheet, VolumeButton, VolumeSlider } from "@/features/music/parts";
import { SearchBox } from "@/features/music/SearchBox";
import { toggleFullscreen } from "./fullscreen";
import {
  ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, CloseIcon, CompassIcon, ExitFullscreenIcon, FullscreenIcon, HeadphonesIcon, HeartIcon, HomeIcon, LibraryIcon,
  MoreIcon, NextIcon, PauseIcon, PlayIcon, PlusIcon, PrevIcon, QueueIcon, RepeatIcon, SearchIcon, ShareIcon,
  ShuffleIcon, UserIcon,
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

export function UpNext({ compact }: { compact?: boolean }) {
  const { queue, index, jumpTo, removeFromQueue } = usePlayer();
  const [expanded, setExpanded] = useState(false);
  const upcoming = queue.slice(index + 1);
  return (
    <div className={`upnext ${compact ? "compact" : ""}`}>
      <div className="upnext-head"><h3>Up next</h3><span className="muted">{upcoming.length ? `${upcoming.length} in queue` : ""}</span></div>
      {upcoming.length === 0 && <p className="muted small">Nothing queued. Use “···” on a song to add it.</p>}
      {(expanded ? upcoming : upcoming.slice(0, 1)).map((s, i) => (
        <div key={`${s.id}-${i}`} className="up-row" onClick={() => jumpTo(index + 1 + i)}>
          <Art song={s} />
          <span className="txt"><b>{s.title}</b><span>{s.artist}</span></span>
          <button className="icon-btn" aria-label={`Remove ${s.title} from queue`}
            onClick={(e) => { e.stopPropagation(); removeFromQueue(index + 1 + i); }}><CloseIcon /></button>
        </div>
      ))}
      {upcoming.length > 1 && <button className="pill ghost upnext-more" aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}>{expanded ? "View less" : "View more"}</button>}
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
function subscribeFullscreen(update: () => void) {
  document.addEventListener("fullscreenchange", update);
  return () => document.removeEventListener("fullscreenchange", update);
}

function FullscreenButton({ onlyWhenActive = false }: { onlyWhenActive?: boolean }) {
  const active = useSyncExternalStore(subscribeFullscreen, () => !!document.fullscreenElement, () => false);
  const toast = useToast();
  if (onlyWhenActive && !active) return null;
  const label = active ? "Exit full screen" : "Enter full screen";
  return <button className="icon-btn" aria-label={label} title={label} onClick={async () => {
    try { await toggleFullscreen(); }
    catch (error) {
      console.error("Could not change full-screen mode:", error);
      toast("Full-screen mode is unavailable.");
    }
  }}>{active ? <ExitFullscreenIcon /> : <FullscreenIcon />}</button>;
}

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
  const submit = () => { if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`); };
  const initial = (user?.displayName || user?.email || "").charAt(0).toUpperCase();
  return (
    <div className="topbar">
      <button className="icon-btn" aria-label="Back" onClick={() => nav(-1)}><ChevronLeftIcon /></button>
      <button className="icon-btn" aria-label="Forward" onClick={() => nav(1)}><ChevronRightIcon /></button>
      <SearchBox value={q} onChange={setQ} onSubmit={submit} />
      <button className="avatar" aria-label="Account" onClick={() => nav("/account")}>{initial || <UserIcon />}</button>
    </div>
  );
}

function NowPlayingPanel({ onClose, onExpand }: { onClose: () => void; onExpand: () => void }) {
  const { current } = usePlayer();
  return (
    <aside className="np-panel">
      <div className="np-head"><span>Now playing</span><div className="row">
        <button className="icon-btn" aria-label="Expand player" title="Expand player" aria-controls="full-player"
          disabled={!current} onClick={onExpand}><ChevronUpIcon /></button>
        <button className="icon-btn" aria-label="Close panel" onClick={onClose}><CloseIcon /></button>
      </div></div>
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

function PlayerBar({ panelOpen, togglePanel, expanded, toggleExpanded }: {
  panelOpen: boolean; togglePanel: () => void; expanded: boolean; toggleExpanded: () => void;
}) {
  const { current } = usePlayer();
  return (
    <footer className={`player-bar${expanded ? " expanded" : ""}`}>
      <div className="pb-left">
        {current && <><Art song={current} /><span className="txt"><b>{current.title}</b><span>{current.artist}</span></span><LikeButton song={current} /></>}
      </div>
      <div className="pb-center"><Transport /><SeekBar /></div>
      <div className="pb-right">
        <FullscreenButton onlyWhenActive />
        <button className="icon-btn" aria-label={expanded ? "Minimise player" : "Expand player"}
          title={expanded ? "Minimise player" : "Expand player"} aria-controls="full-player" aria-expanded={expanded}
          disabled={!current} onClick={toggleExpanded}>{expanded ? <ChevronDownIcon /> : <ChevronUpIcon />}</button>
        <button className={`icon-btn ${panelOpen ? "active" : ""}`} aria-label="Toggle now playing panel" onClick={togglePanel}><QueueIcon /></button>
        <VolumeButton /><VolumeSlider />
      </div>
    </footer>
  );
}

function DesktopShell({ children }: { children: ReactNode }) {
  const [panel, setPanel] = useState(true);
  const [full, setFull] = useState(false);
  const { current } = usePlayer();
  return (
    <div className={`d-app ${panel ? "with-panel" : ""}`}>
      <Sidebar />
      <main className="d-main"><Topbar /><div className="d-scroll">{children}</div></main>
      {panel && <NowPlayingPanel onClose={() => setPanel(false)} onExpand={() => setFull(true)} />}
      <PlayerBar panelOpen={panel} togglePanel={() => setPanel((p) => !p)} expanded={full && !!current}
        toggleExpanded={() => setFull((value) => !value)} />
      <DesktopFullPlayer open={full && !!current} onClose={() => setFull(false)} />
    </div>
  );
}

function DesktopFullPlayer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { current, playing } = usePlayer();
  return (
    <section id="full-player" className={`desktop-full-player ${open ? "open" : ""}`} aria-label="Expanded now playing"
      aria-hidden={!open} inert={!open}>
      {current && <div className="desktop-full-backdrop" aria-hidden="true"><Art song={current} /></div>}
      <header className="desktop-full-head">
        <button className="icon-btn" aria-label="Minimise player" title="Minimise player" onClick={onClose}><ChevronDownIcon /></button>
        <b>Now playing</b>
        <FullscreenButton />
      </header>
      {current && <div className="desktop-full-content">
        <div className={`cd-disc${playing ? " playing" : ""}`}><Art song={current} big className="cd-art" /></div>
        <div className="desktop-full-title"><h2>{current.title}</h2><p>{current.artist}</p></div>
      </div>}
    </section>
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
    <section id="full-player" className={`full-player ${open ? "open" : ""}`} aria-hidden={!open} inert={!open}>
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
    <div className="mini">
      <button className="mini-info" aria-label="Open player" aria-controls="full-player" onClick={onOpen}>
        <Art song={current} />
        <span className="txt"><b>{current.title}</b><span>{current.artist}</span></span>
      </button>
      <LikeButton song={current} />
      <PlayPause size="sm" />
      <button className="icon-btn" aria-label="Expand player" title="Expand player" aria-controls="full-player"
        onClick={onOpen}><ChevronUpIcon /></button>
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
      <FullPlayer open={full && !!current} onClose={() => setFull(false)} />
    </div>
  );
}

/** Picks the mobile or desktop layout from the current screen width, live. */
export default function Shell({ children }: { children: ReactNode }) {
  return useIsDesktop() ? <DesktopShell>{children}</DesktopShell> : <MobileShell>{children}</MobileShell>;
}
