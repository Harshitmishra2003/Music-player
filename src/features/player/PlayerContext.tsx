import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Song } from "@/shared/types";
import { loadYouTubeApi } from "@/features/music";
import { appendRelatedSongs, searchArtistSongs } from "@/features/music/youtube";
import type { YTPlayer } from "@/features/music";
import { useToast } from "@/shared/Toast";
import { useListening } from "@/features/history";
import { createYouTubeSession, toggleYouTubePlayer } from "./youtubeSession";
import { restoredPlaybackTime } from "./playbackTime";
import { recordTasteEvent } from "@/features/music/taste";

export type Repeat = "off" | "all" | "one";
export type AudioPreset = "flat" | "bass" | "vocal" | "treble";
export type StreamQuality = "auto" | "low" | "medium" | "high";
// eslint-disable-next-line react-refresh/only-export-components
export const STREAM_QUALITIES: readonly StreamQuality[] = ["auto", "low", "medium", "high"];
const youtubeQuality: Record<StreamQuality, string> = {
  auto: "default", low: "small", medium: "medium", high: "hd720",
};

function applyStreamQuality(player: YTPlayer, quality: StreamQuality) {
  try { player.setPlaybackQuality?.(youtubeQuality[quality]); }
  catch (error) { console.warn("Could not apply streaming quality:", error); }
}

export interface Source { id: string; name: string }

interface PlayerValue {
  queue: Song[];
  index: number;
  current: Song | null;
  playing: boolean;
  buffering: boolean;
  time: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  autoplay: boolean;
  repeat: Repeat;
  source: Source;
  streamQuality: StreamQuality;
  setStreamQuality: (quality: StreamQuality) => void;
  audioPreset: AudioPreset;
  balance: number;
  playbackSpeed: number;
  enhancementEnabled: boolean;
  setAudioPreset: (preset: AudioPreset) => void;
  setBalance: (balance: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  setEnhancementEnabled: (enabled: boolean) => void;
  playQueue: (songs: Song[], start?: number, source?: Source) => void;
  jumpTo: (i: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
  toggleShuffle: () => void;
  toggleAutoplay: () => void;
  cycleRepeat: () => void;
  enqueue: (song: Song) => void;
  playNext: (song: Song) => void;
  removeFromQueue: (i: number) => void;
}

const PlayerContext = createContext<PlayerValue | null>(null);
// eslint-disable-next-line react-refresh/only-export-components
export function usePlayer(): PlayerValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used inside <PlayerProvider>");
  return ctx;
}

// YouTube IFrame player states
const YT_ENDED = 0, YT_PLAYING = 1, YT_PAUSED = 2, YT_BUFFERING = 3;

export function PlayerProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const { uid: listeningUid, recordListen } = useListening();

  const [queue, setQueue] = useState<Song[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("mp-player-queue") ?? "[]") as Song[];
      return Array.isArray(saved) ? saved.filter((song) => song.source === "youtube") : [];
    } catch { return []; }
  });
  const [index, setIndex] = useState(() => {
    const saved = Number(sessionStorage.getItem("mp-player-index") ?? 0);
    return Number.isFinite(saved) ? Math.max(0, saved) : 0;
  });
  const [loadKey, setLoadKey] = useState(queue.length ? 1 : 0); // bumps whenever a track must (re)load
  const [listenCycle, setListenCycle] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [time, setTime] = useState(() => restoredPlaybackTime(
    Number(sessionStorage.getItem("mp-player-time") ?? 0),
    queue[index]?.duration,
  ));
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() =>
    Number(sessionStorage.getItem("mp-player-volume") ?? 0.8),
  );
  const [shuffle, setShuffle] = useState(false);
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem("mp-autoplay") !== "false");
  const [repeat, setRepeat] = useState<Repeat>("off");
  const [streamQuality, setStreamQuality] = useState<StreamQuality>(() => {
    try {
      const saved = localStorage.getItem("mp-stream-quality");
      return STREAM_QUALITIES.find((quality) => quality === saved) ?? "auto";
    } catch (error) {
      console.warn("Could not read streaming quality:", error);
      return "auto";
    }
  });
  const [source, setSource] = useState<Source>(() => {
    try { return JSON.parse(sessionStorage.getItem("mp-player-source") ?? "{}") as Source; }
    catch { return { id: "", name: "" }; }
  });
  const [audioPreset, setAudioPresetState] = useState<AudioPreset>(() =>
    (localStorage.getItem("mp-audio-preset") as AudioPreset) || "flat",
  );
  const [balance, setBalanceState] = useState(() =>
    Number(localStorage.getItem("mp-audio-balance") ?? 0),
  );
  const [playbackSpeed, setPlaybackSpeedState] = useState(() =>
    Number(localStorage.getItem("mp-playback-speed") ?? 1),
  );
  const [enhancementEnabled, setEnhancementEnabledState] = useState(() =>
    localStorage.getItem("mp-audio-enhancement") !== "false",
  );
  const [graphVersion, setGraphVersion] = useState(0);

  const audio = useRef<HTMLAudioElement | null>(null); // local files
  const localGraph = useRef<{
    context: AudioContext;
    bass: BiquadFilterNode;
    mid: BiquadFilterNode;
    treble: BiquadFilterNode;
    panner: StereoPannerNode;
    compressor: DynamicsCompressorNode;
    output: GainNode;
  } | null>(null);
  const graphFailed = useRef(false);
  const yt = useRef<YTPlayer | null>(null); // YouTube (hidden iframe, audio only)
  const ytSession = useRef<ReturnType<typeof createYouTubeSession> | null>(null);
  const errorStreak = useRef(0);
  const timeRef = useRef(time);
  const restorePosition = useRef(queue[index]?.source === "youtube" ? time : null);
  const queueRequest = useRef(0);
  useEffect(() => () => { queueRequest.current += 1; }, []);

  // Latest values for callbacks that must stay stable (event handlers, media keys)
  const live = useRef({ queue, index, shuffle, repeat, volume, autoplay, streamQuality });
  useEffect(() => { live.current = { queue, index, shuffle, repeat, volume, autoplay, streamQuality }; });

  const currentOf = () => live.current.queue[live.current.index] as Song | undefined;

  const prepareLocalAudio = useCallback(() => {
    const element = audio.current;
    if (!element || graphFailed.current) return;
    if (!localGraph.current) {
      let context: AudioContext | undefined;
      try {
        context = new AudioContext();
        const bass = context.createBiquadFilter();
        bass.type = "lowshelf";
        bass.frequency.value = 90;
        const mid = context.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = 1100;
        mid.Q.value = 0.9;
        const treble = context.createBiquadFilter();
        treble.type = "highshelf";
        treble.frequency.value = 5000;
        const compressor = context.createDynamicsCompressor();
        compressor.knee.value = 12;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.25;
        const output = context.createGain();
        const panner = context.createStereoPanner();
        bass.connect(mid).connect(treble).connect(compressor).connect(output).connect(panner).connect(context.destination);
        const source = context.createMediaElementSource(element);
        source.connect(bass);
        localGraph.current = { context, bass, mid, treble, panner, compressor, output };
        setGraphVersion((version) => version + 1);
      } catch (error) {
        console.error("Could not initialize local audio enhancement:", error);
        graphFailed.current = true;
        toast("Audio enhancement is unavailable in this browser.");
        if (context) void context.close().catch((err) => console.error("Could not close audio context:", err));
        return;
      }
    }
    const context = localGraph.current.context;
    if (context.state === "suspended") {
      void context.resume().catch((error) => {
        console.error("Could not resume local audio:", error);
        toast("Couldn't start audio enhancement. Please press Play again.");
      });
    }
  }, [toast]);

  const stopAll = useCallback(() => {
    audio.current?.pause();
    yt.current?.pauseVideo();
    setPlaying(false);
  }, []);

  const previousUid = useRef(listeningUid);
  useEffect(() => {
    const previous = previousUid.current;
    previousUid.current = listeningUid;
    if (previous !== listeningUid) queueRequest.current += 1;
    if (!previous || previous === listeningUid) return;
    stopAll();
    yt.current?.stopVideo();
    audio.current?.removeAttribute("src");
    restorePosition.current = null;
    timeRef.current = 0;
    live.current.queue = [];
    live.current.index = 0;
    // Reset player state when its account session ends.
    setQueue([]);
    setIndex(0);
    setSource({ id: "", name: "" });
    setTime(0);
    setDuration(0);
    setBuffering(false);
    setLoadKey((key) => key + 1);
  }, [listeningUid, stopAll]);

  const restart = useCallback(() => {
    const cur = currentOf();
    if (cur) setListenCycle((cycle) => cycle + 1);
    timeRef.current = 0;
    setTime(0);
    if (cur?.source === "local" && audio.current) {
      audio.current.currentTime = 0;
      audio.current.play().catch(() => {});
    } else if (yt.current) {
      yt.current.seekTo(0, true);
      yt.current.playVideo();
    }
  }, []);

  /** Move to the next/previous track. `auto` = triggered by the track ending. */
  const advance = useCallback((dir: 1 | -1, auto: boolean) => {
    restorePosition.current = null;
    timeRef.current = 0;
    setTime(0);
    const { queue: q, index: i, shuffle: sh, repeat: rp } = live.current;
    const n = q.length;
    if (!n) return;
    if (auto && rp === "one") return restart();

    let ni = i + dir;
    if (sh && n > 1 && dir === 1) {
      do { ni = Math.floor(Math.random() * n); } while (ni === i);
    }
    if (ni >= n) {
      if (rp === "all" || !auto) ni = 0;
      else { stopAll(); return; } // end of queue, repeat off
    }
    if (ni < 0) ni = n - 1;
    setIndex(ni);
    setLoadKey((k) => k + 1);
  }, [restart, stopAll]);

  const onTrackError = useCallback(() => {
    errorStreak.current += 1;
    if (errorStreak.current >= Math.max(live.current.queue.length, 1)) {
      errorStreak.current = 0;
      stopAll();
      toast("Couldn't play this track.");
      return;
    }
    toast("That track can't be played here — skipping.");
    advance(1, true);
  }, [advance, stopAll, toast]);

  const onTrackEnded = useCallback(() => {
    const song = currentOf();
    if (listeningUid && song?.source === "youtube" && timeRef.current < 10) {
      void recordTasteEvent(listeningUid, { type: "skip", song }).catch((error: unknown) => {
        console.error("Could not update taste after a skip:", error);
        toast("Couldn't update your learned music taste.");
      });
    }
    if (live.current.autoplay) advance(1, true);
    else stopAll();
  }, [advance, listeningUid, stopAll, toast]);

  /* ---------- local-file engine (plain <audio>) ---------- */
  useEffect(() => {
    const a = new Audio();
    a.preload = "auto";
    audio.current = a;
    graphFailed.current = false;
    const isLocal = () => currentOf()?.source === "local";
    a.addEventListener("play", () => {
      if (!isLocal()) return;
      setPlaying(true);
      const graph = localGraph.current;
      if (graph?.context.state === "suspended") {
        void graph.context.resume().catch((error) => {
          console.error("Could not resume local audio:", error);
          toast("Couldn't start audio enhancement. Please press Play again.");
        });
      }
    });
    a.addEventListener("pause", () => isLocal() && setPlaying(false));
    a.addEventListener("playing", () => { errorStreak.current = 0; setBuffering(false); });
    a.addEventListener("waiting", () => isLocal() && setBuffering(true));
    a.addEventListener("timeupdate", () => { if (isLocal()) { timeRef.current = a.currentTime; setTime(a.currentTime); } });
    a.addEventListener("loadedmetadata", () => isLocal() && setDuration(a.duration));
    a.addEventListener("ended", () => { if (isLocal()) onTrackEnded(); });
    a.addEventListener("error", () => isLocal() && a.src && onTrackError());
    return () => {
      a.pause();
      a.removeAttribute("src");
      audio.current = null;
      const graph = localGraph.current;
      localGraph.current = null;
      if (graph) void graph.context.close().catch((error) => console.error("Could not close audio context:", error));
    };
  }, [onTrackEnded, onTrackError, toast]);

  /* ---------- YouTube engine (hidden iframe, audio only) ---------- */
  useEffect(() => {
    const session = createYouTubeSession(loadYouTubeApi, {
      onReady: (player) => { yt.current = player; },
      onStateChange: (state, player) => {
        if (currentOf()?.source !== "youtube") return;
        if (state === YT_PLAYING) {
          applyStreamQuality(player, live.current.streamQuality);
          errorStreak.current = 0; setPlaying(true); setBuffering(false); setDuration(player.getDuration());
        }
        else if (state === YT_PAUSED) setPlaying(false);
        else if (state === YT_BUFFERING) setBuffering(true);
        else if (state === YT_ENDED) onTrackEnded();
      },
      onError: () => { if (currentOf()?.source === "youtube") onTrackError(); },
    });
    ytSession.current = session;
    return () => {
      session.dispose();
      ytSession.current = null;
      yt.current = null;
    };
  }, [onTrackEnded, onTrackError]);

  /* ---------- load the current track whenever loadKey changes ---------- */
  useEffect(() => {
    const song = currentOf();
    let cancelled = false;
    if (!song) { stopAll(); return; }
    if (restorePosition.current === null) {
      timeRef.current = 0;
      setTime(0);
    }
    setDuration(song.duration ?? 0);
    setBuffering(true);

    if (song.source === "local") {
      yt.current?.stopVideo();
      const a = audio.current!;
      a.src = song.src ?? "";
      a.volume = live.current.volume;
      a.play().catch(() => {});
    } else {
      audio.current?.pause();
      ytSession.current!.ensure()
        .then((p) => {
          if (cancelled) return;
          p.setVolume(live.current.volume * 100);
          if (restorePosition.current !== null) {
            p.cueVideoById({ videoId: song.videoId!, startSeconds: restorePosition.current });
            restorePosition.current = null;
            setBuffering(false);
          } else {
            const videoId = song.videoId!;
            try { p.loadVideoById({ videoId, suggestedQuality: youtubeQuality[live.current.streamQuality] }); }
            catch (error) {
              console.warn("Retrying track without a quality suggestion:", error);
              p.loadVideoById(videoId);
            }
          }
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          console.error("Could not load music player:", error);
          setBuffering(false);
          toast("Couldn't load the music player. Check your connection.");
        });
    }
    return () => { cancelled = true; };
  }, [loadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- progress polling for the YouTube engine ---------- */
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      if (currentOf()?.source !== "youtube" || !yt.current) return;
      const t = yt.current.getCurrentTime();
      timeRef.current = t;
      setTime(t);
      const d = yt.current.getDuration();
      if (d) setDuration(d);
    }, 500);
    return () => window.clearInterval(id);
  }, [playing]);

  /* ---------- controls ---------- */
  useEffect(() => {
    try { localStorage.setItem("mp-stream-quality", streamQuality); }
    catch (error) { console.warn("Could not save streaming quality:", error); }
    if (currentOf()?.source === "youtube" && yt.current) applyStreamQuality(yt.current, streamQuality);
  }, [streamQuality]);

  useEffect(() => {
    const graph = localGraph.current;
    if (graph) {
      const settings = {
        flat: [0, 0, 0, 1, -100, 1],
        bass: [8, 1, 0, 1.05, -16, 2.5],
        vocal: [1, 5, 2, 1.02, -18, 3],
        treble: [-1, 2, 7, 1.02, -18, 2],
      }[audioPreset];
      const enabled = enhancementEnabled;
      const now = graph.context.currentTime;
      graph.bass.gain.setTargetAtTime(enabled ? settings[0] : 0, now, 0.08);
      graph.mid.gain.setTargetAtTime(enabled ? settings[1] : 0, now, 0.08);
      graph.treble.gain.setTargetAtTime(enabled ? settings[2] : 0, now, 0.08);
      graph.output.gain.setTargetAtTime(enabled ? settings[3] : 1, now, 0.08);
      graph.compressor.threshold.setTargetAtTime(enabled ? settings[4] : -100, now, 0.08);
      graph.compressor.ratio.setTargetAtTime(enabled ? settings[5] : 1, now, 0.08);
      graph.panner.pan.setTargetAtTime(enabled ? Math.max(-1, Math.min(1, balance)) : 0, now, 0.05);
    }
    if (audio.current) audio.current.playbackRate = playbackSpeed;
    yt.current?.setPlaybackRate(playbackSpeed);
  }, [audioPreset, balance, playbackSpeed, enhancementEnabled, graphVersion]);

  useEffect(() => {
    localStorage.setItem("mp-audio-preset", audioPreset);
  }, [audioPreset]);
  useEffect(() => {
    localStorage.setItem("mp-audio-balance", String(balance));
  }, [balance]);
  useEffect(() => {
    localStorage.setItem("mp-playback-speed", String(playbackSpeed));
  }, [playbackSpeed]);
  useEffect(() => {
    localStorage.setItem("mp-audio-enhancement", String(enhancementEnabled));
  }, [enhancementEnabled]);
  useEffect(() => {
    localStorage.setItem("mp-autoplay", String(autoplay));
  }, [autoplay]);
  useEffect(() => {
    const youtubeQueue = queue.filter((song) => song.source === "youtube");
    const currentIsYoutube = queue[index]?.source === "youtube";
    sessionStorage.setItem("mp-player-queue", JSON.stringify(currentIsYoutube ? youtubeQueue : []));
    sessionStorage.setItem("mp-player-index", String(currentIsYoutube ? queue.slice(0, index).filter((song) => song.source === "youtube").length : 0));
    sessionStorage.setItem("mp-player-source", JSON.stringify(source));
  }, [queue, index, source]);
  useEffect(() => {
    sessionStorage.setItem("mp-player-time", String(time));
  }, [time]);
  useEffect(() => {
    sessionStorage.setItem("mp-player-volume", String(volume));
  }, [volume]);

  const playQueue = useCallback((songs: Song[], start = 0, src: Source = { id: "", name: "" }) => {
    if (!songs.length) return;
    const request = ++queueRequest.current;
    const selected = songs[Math.min(Math.max(start, 0), songs.length - 1)];
    restorePosition.current = null;
    timeRef.current = 0;
    setTime(0);
    if (songs.some((song) => song.source === "local")) prepareLocalAudio();
    errorStreak.current = 0;
    setQueue(songs);
    setIndex(Math.min(Math.max(start, 0), songs.length - 1));
    setSource(src);
    setLoadKey((k) => k + 1);
    if (src.id.startsWith("search:") && selected.source === "youtube" && selected.artist.trim()) {
      void searchArtistSongs(selected.artist).then((related) => {
        if (queueRequest.current !== request) return;
        setQueue((current) => appendRelatedSongs(current, related));
      }).catch((error: unknown) => {
        console.error("Could not load more songs by this artist:", error);
        if (queueRequest.current === request) toast("Couldn't add more songs by this artist.");
      });
    }
  }, [prepareLocalAudio, toast]);

  const jumpTo = useCallback((i: number) => {
    restorePosition.current = null;
    timeRef.current = 0;
    setTime(0);
    if (live.current.queue[i]?.source === "local") prepareLocalAudio();
    setIndex(i);
    setLoadKey((k) => k + 1);
  }, [prepareLocalAudio]);

  const toggle = useCallback(() => {
    const cur = currentOf();
    if (!cur) return;
    if (cur.source === "local") {
      const a = audio.current!;
      prepareLocalAudio();
      if (a.paused) a.play().catch(() => {}); else a.pause();
    } else if (yt.current) {
      toggleYouTubePlayer(yt.current);
    } else {
      const session = ytSession.current;
      if (!session) return;
      const selectedSongId = cur.id;
      void session.ensure().then((player) => {
        if (currentOf()?.id !== selectedSongId) return;
        toggleYouTubePlayer(player);
      }).catch((error: unknown) => {
        console.error("Could not start music player:", error);
        setBuffering(false);
        toast("Couldn't start playback. Check your connection.");
      });
    }
  }, [prepareLocalAudio, toast]);

  const next = useCallback(() => advance(1, false), [advance]);
  const prev = useCallback(() => {
    if (timeRef.current > 3) restart();
    else advance(-1, false);
  }, [advance, restart]);

  const seek = useCallback((s: number) => {
    const cur = currentOf();
    if (cur?.source === "local" && audio.current) audio.current.currentTime = s;
    else yt.current?.seekTo(s, true);
    timeRef.current = s;
    setTime(s);
  }, []);

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    if (audio.current) audio.current.volume = v;
    yt.current?.setVolume(v * 100);
  }, []);

  const setAudioPreset = useCallback((preset: AudioPreset) => setAudioPresetState(preset), []);
  const setBalance = useCallback((value: number) => setBalanceState(value), []);
  const setPlaybackSpeed = useCallback((speed: number) => setPlaybackSpeedState(speed), []);
  const setEnhancementEnabled = useCallback((enabled: boolean) => setEnhancementEnabledState(enabled), []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const toggleAutoplay = useCallback(() => setAutoplay((value) => !value), []);
  const cycleRepeat = useCallback(() => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off")), []);

  const enqueue = useCallback((song: Song) => {
    if (!live.current.queue.length) { playQueue([song], 0, { id: "", name: "Queue" }); return; }
    setQueue((q) => [...q, song]);
    toast("Added to queue");
  }, [playQueue, toast]);

  const playNext = useCallback((song: Song) => {
    if (!live.current.queue.length) { playQueue([song], 0, { id: "", name: "Queue" }); return; }
    setQueue((q) => { const c = [...q]; c.splice(live.current.index + 1, 0, song); return c; });
    toast("Playing next");
  }, [playQueue, toast]);

  const removeFromQueue = useCallback((i: number) => {
    const { index: cur, queue: q } = live.current;
    if (i === cur) return; // the playing track can't be removed
    setQueue(q.filter((_, j) => j !== i));
    if (i < cur) setIndex(cur - 1);
  }, []);

  const current = queue[index] ?? null;

  const listenProgress = useRef({ key: "", elapsed: 0, recorded: false });
  useEffect(() => {
    const key = `${listeningUid}:${loadKey}:${listenCycle}:${current?.id ?? ""}`;
    if (listenProgress.current.key !== key) {
      listenProgress.current = { key, elapsed: 0, recorded: false };
    }
    const progress = listenProgress.current;
    if (!listeningUid || !current || current.source !== "youtube" || !playing || buffering || progress.recorded) return;
    const started = performance.now();
    const timer = window.setTimeout(() => {
      progress.recorded = true;
      void recordListen(current, source.id);
    }, Math.max(0, 30_000 - progress.elapsed));
    return () => {
      window.clearTimeout(timer);
      if (!progress.recorded) progress.elapsed += performance.now() - started;
    };
  }, [listeningUid, loadKey, listenCycle, current, playing, buffering, recordListen, source.id]);

  const completedTasteKey = useRef("");
  useEffect(() => {
    if (!listeningUid || current?.source !== "youtube" || !duration || time / duration < 0.8) return;
    const key = `${listeningUid}:${loadKey}:${listenCycle}:${current.id}`;
    if (completedTasteKey.current === key) return;
    completedTasteKey.current = key;
    void recordTasteEvent(listeningUid, { type: "completed", song: current }).catch((error: unknown) => {
      console.error("Could not update taste after a completed listen:", error);
      toast("Couldn't update your learned music taste.");
    });
  }, [listeningUid, current, duration, time, loadKey, listenCycle, toast]);

  /* ---------- lock-screen / media-key controls ---------- */
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (!current) { ms.metadata = null; ms.playbackState = "none"; return; }
    const art = current.videoId ? `https://i.ytimg.com/vi/${current.videoId}/mqdefault.jpg` : current.thumbnail;
    ms.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist,
      artwork: art ? [{ src: art, sizes: "320x180", type: "image/jpeg" }] : [],
    });
    ms.playbackState = playing ? "playing" : "paused";
    ms.setActionHandler("play", toggle);
    ms.setActionHandler("pause", toggle);
    ms.setActionHandler("previoustrack", prev);
    ms.setActionHandler("nexttrack", next);
  }, [current, playing, toggle, prev, next]);

  return (
    <PlayerContext.Provider
      value={{
        queue, index, current, playing, buffering, time, duration, volume, shuffle, autoplay, repeat, source,
        playQueue, jumpTo, toggle, next, prev, seek, setVolume, toggleShuffle, toggleAutoplay, cycleRepeat,
        enqueue, playNext, removeFromQueue, audioPreset, balance, playbackSpeed, enhancementEnabled,
        setAudioPreset, setBalance, setPlaybackSpeed, setEnhancementEnabled, streamQuality, setStreamQuality,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}
