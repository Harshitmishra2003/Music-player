import type { YTNamespace, YTPlayer } from "@/features/music/youtube";

interface PlayerEvents {
  onReady: (player: YTPlayer) => void;
  onStateChange: (state: number, player: YTPlayer) => void;
  onError: () => void;
}

export function toggleYouTubePlayer(player: YTPlayer): void {
  if (player.getPlayerState() === 1) player.pauseVideo();
  else player.playVideo();
}

export function createYouTubeSession(loadApi: () => Promise<YTNamespace>, events: PlayerEvents) {
  let disposed = false;
  let host: HTMLDivElement | null = null;
  let player: YTPlayer | null = null;
  let pending: Promise<YTPlayer> | null = null;
  let rejectPending: ((reason: Error) => void) | null = null;

  const ensure = (): Promise<YTPlayer> => {
    if (disposed) return Promise.reject(new Error("Player session has ended."));
    if (pending) return pending;
    pending = new Promise<YTPlayer>((resolve, reject) => {
      rejectPending = reject;
      let api: Promise<YTNamespace>;
      try {
        api = loadApi();
      } catch (error) {
        api = Promise.reject(error);
      }
      api.then((YT) => {
        if (disposed) return;
        host = document.createElement("div");
        host.className = "yt-host";
        const inner = document.createElement("div");
        host.appendChild(inner);
        document.body.appendChild(host);
        player = new YT.Player(inner, {
          width: "200", height: "200",
          playerVars: { playsinline: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, origin: window.location.origin },
          events: {
            onReady: () => {
              if (disposed || !player) return;
              rejectPending = null;
              events.onReady(player);
              resolve(player);
            },
            onStateChange: (event) => {
              if (!disposed && player) events.onStateChange(event.data, player);
            },
            onError: () => { if (!disposed) events.onError(); },
          },
        });
      }).catch((error: unknown) => {
        rejectPending = null;
        if (!disposed) {
          try {
            player?.destroy();
          } catch (cleanupError) {
            console.error("Could not destroy music player:", cleanupError);
          } finally {
            host?.remove();
            host = null;
            player = null;
            pending = null;
          }
        }
        reject(error);
      });
    });
    return pending;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    rejectPending?.(new Error("Player session has ended."));
    rejectPending = null;
    try {
      player?.destroy();
    } catch (error) {
      console.error("Could not destroy music player:", error);
    } finally {
      host?.remove();
      player = null;
      host = null;
    }
  };

  return { ensure, dispose };
}
