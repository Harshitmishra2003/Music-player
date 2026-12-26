import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { usePlayer } from "@/features/player";
import type { Source } from "@/features/player";
import { useLibrary } from "@/features/library";
import { isAllowedTrack } from "@/shared/duration";
import { fmt } from "@/shared/hooks";
import { cleanSongTitle } from "@/shared/songTitle";
import type { Song } from "@/shared/types";
import {
  CloseIcon, HeartIcon, MoreIcon, MusicIcon, PlusIcon, VolumeIcon, VolumeLowIcon, VolumeMuteIcon,
} from "@/shared/icons";

/* ---------- Artwork ---------- */
export function Art({ song, big, className = "" }: { song?: Song | null; big?: boolean; className?: string }) {
  const [failed, setFailed] = useState<string>();
  const id = song?.videoId;
  const src = id
    ? big && failed !== id
      ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`
      : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`
    : song?.thumbnail;
  return (
    <div className={`art ${className}`}>
      {src ? <img src={src} alt="" loading="lazy" onError={() => setFailed(id)} /> : <MusicIcon />}
    </div>
  );
}

/* ---------- Sliders ---------- */
function Range(props: {
  value: number; max: number; label: string; className?: string;
  onChange: (v: number) => void; onCommit?: () => void; step?: number | "any";
}) {
  const pct = props.max > 0 ? Math.min(100, (props.value / props.max) * 100) : 0;
  return (
    <input
      type="range" className={`range ${props.className ?? ""}`}
      min={0} max={props.max || 1} step={props.step ?? "any"} value={props.value}
      aria-label={props.label}
      style={{ "--pct": `${pct}%` } as CSSProperties}
      onChange={(e) => props.onChange(Number(e.target.value))}
      onPointerUp={props.onCommit} onKeyUp={props.onCommit}
    />
  );
}

/** Seek bar with elapsed / total labels. Seeks once, when the drag is released. */
export function SeekBar({ className = "" }: { className?: string }) {
  const { time, duration, seek } = usePlayer();
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? time;
  return (
    <div className={`seek ${className}`}>
      <span className="t">{fmt(shown)}</span>
      <Range
        label="Seek" value={shown} max={duration}
        onChange={setDrag}
        onCommit={() => { if (drag !== null) { seek(drag); setDrag(null); } }}
      />
      <span className="t">{fmt(duration)}</span>
    </div>
  );
}

export function VolumeSlider() {
  const { volume, setVolume } = usePlayer();
  return <Range label="Volume" className="vol" value={volume} max={1} step={0.01} onChange={setVolume} />;
}

/** Speaker icon that reflects the current level; clicking mutes or restores the previous level. */
export function VolumeButton() {
  const { volume, setVolume } = usePlayer();
  const [previous, setPrevious] = useState(0.8);
  const Icon = volume === 0 ? VolumeMuteIcon : volume < 0.5 ? VolumeLowIcon : VolumeIcon;
  return (
    <button className="icon-btn" aria-label={volume === 0 ? "Unmute" : "Mute"} onClick={() => {
      if (volume === 0) setVolume(previous);
      else { setPrevious(volume); setVolume(0); }
    }}><Icon /></button>
  );
}

/* ---------- Like button ---------- */
export function LikeButton({ song, className = "" }: { song: Song; className?: string }) {
  const { isLiked, toggleLike } = useLibrary();
  const on = isLiked(song);
  return (
    <button
      className={`icon-btn like ${on ? "on" : ""} ${className}`}
      aria-label={on ? "Remove from Liked songs" : "Add to Liked songs"} aria-pressed={on}
      onClick={(e) => { e.stopPropagation(); toggleLike(song); }}
    >
      <HeartIcon />
    </button>
  );
}

/* ---------- Song action sheet (queue / like / save to playlist) ---------- */
export function SongSheet({ song, onClose, onRemove }: { song: Song; onClose: () => void; onRemove?: () => void }) {
  const { enqueue, playNext } = usePlayer();
  const { playlists, isLiked, toggleLike, addToPlaylist, createPlaylist } = useLibrary();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  const act = (fn: () => unknown) => async () => { await fn(); onClose(); };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Song actions" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <Art song={song} />
          <div className="grow"><b>{song.title}</b><span>{song.artist}</span></div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </div>
        <button className="sheet-item" onClick={act(() => playNext(song))}>Play next</button>
        <button className="sheet-item" onClick={act(() => enqueue(song))}>Add to queue</button>
        <button className="sheet-item" onClick={act(() => toggleLike(song))}>
          {isLiked(song) ? "Remove from Liked songs" : "Add to Liked songs"}
        </button>
        {onRemove && <button className="sheet-item danger" onClick={act(onRemove)}>Remove from this playlist</button>}

        <div className="sheet-label">Save to playlist</div>
        <div className="sheet-lists">
          {playlists.map((l) => (
            <button key={l.id} className="sheet-item" onClick={act(() => addToPlaylist(l.id, song))}>
              {l.name}<span className="muted"> · {l.songs.length}</span>
            </button>
          ))}
          {creating ? (
            <form
              className="inline-form"
              onSubmit={async (e) => { e.preventDefault(); if (await createPlaylist(name, song)) onClose(); }}
            >
              <input autoFocus placeholder="Playlist name" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="pill" type="submit">Create</button>
            </form>
          ) : (
            <button className="sheet-item accent" onClick={() => setCreating(true)}><PlusIcon /> New playlist</button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Track list ---------- */
export function TrackList({
  songs, source, onRemove, empty,
}: { songs: Song[]; source: Source; onRemove?: (song: Song) => void; empty?: ReactNode }) {
  const { current, playing, playQueue } = usePlayer();
  const [menu, setMenu] = useState<Song | null>(null);
  const allowedSongs = songs.filter(isAllowedTrack);

  if (!allowedSongs.length) return <div className="empty">{empty ?? "Nothing here yet."}</div>;

  return (
    <>
      <div className="tracks" role="list">
        <div className="track head" aria-hidden="true">
          <span className="idx">#</span><span>Title</span><span /><span className="dur">Time</span><span />
        </div>
        {allowedSongs.map((s, i) => {
          const isCur = current?.id === s.id;
          const title = cleanSongTitle(s.title);
          return (
            <div
              key={`${s.id}-${i}`} role="listitem" tabIndex={0}
              className={`track ${isCur ? "cur" : ""}`}
              onClick={() => playQueue(allowedSongs, i, source)}
              onKeyDown={(e) => { if (e.key === "Enter") playQueue(allowedSongs, i, source); }}
            >
              <span className="idx">{isCur && playing ? <i className="eq" aria-label="Playing"><b /><b /><b /></i> : i + 1}</span>
              <span className="who">
                <Art song={s} />
                <span className="txt" title={s.description || undefined}><b>{title}</b><span>{s.artist}</span></span>
              </span>
              <LikeButton song={s} className="row-like" />
              <span className="dur">{s.duration ? fmt(s.duration) : ""}</span>
              <button className="icon-btn" aria-label={`More options for ${title}`}
                onClick={(e) => { e.stopPropagation(); setMenu(s); }}>
                <MoreIcon />
              </button>
            </div>
          );
        })}
      </div>
      {menu && <SongSheet song={menu} onClose={() => setMenu(null)} onRemove={onRemove ? () => onRemove(menu) : undefined} />}
    </>
  );
}

/* ---------- Horizontal card (Home) ---------- */
export function Card({ song, title, sub, onClick }: { song?: Song | null; title: string; sub: string; onClick: () => void }) {
  return (
    <button className="card" onClick={onClick}>
      <Art song={song} />
      <b>{title}</b>
      <span>{sub}</span>
    </button>
  );
}
