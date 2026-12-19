import { afterEach, describe, expect, it, vi } from "vitest";
import type { YTNamespace, YTPlayer } from "@/features/music/youtube";
import { createYouTubeSession, toggleYouTubePlayer } from "./youtubeSession";

type Options = ConstructorParameters<YTNamespace["Player"]>[1];

function setup() {
  const remove = vi.fn();
  vi.stubGlobal("document", {
    createElement: () => ({ className: "", appendChild: vi.fn(), remove }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal("window", { location: { origin: "http://localhost" } });
  const players: MockPlayer[] = [];
  class MockPlayer implements YTPlayer {
    options: Options;
    loadVideoById = vi.fn();
    cueVideoById = vi.fn();
    playVideo = vi.fn();
    pauseVideo = vi.fn();
    stopVideo = vi.fn();
    seekTo = vi.fn();
    setVolume = vi.fn();
    getCurrentTime = vi.fn(() => 0);
    getDuration = vi.fn(() => 0);
    getPlayerState = vi.fn(() => 0);
    setPlaybackRate = vi.fn();
    destroy = vi.fn();
    constructor(_element: HTMLElement, options: Options) {
      this.options = options;
      players.push(this);
    }
  }
  const callbacks = { onReady: vi.fn(), onStateChange: vi.fn(), onError: vi.fn() };
  return { api: { Player: MockPlayer }, callbacks, players, remove };
}

afterEach(() => vi.unstubAllGlobals());

describe("YouTube player session", () => {
  it("shares one player across rapid requests and destroys it on disposal", async () => {
    const { api, callbacks, players, remove } = setup();
    const session = createYouTubeSession(() => Promise.resolve(api), callbacks);
    const first = session.ensure();
    expect(session.ensure()).toBe(first);
    await Promise.resolve();
    expect(players).toHaveLength(1);
    players[0].options.events?.onReady?.();
    await expect(first).resolves.toBe(players[0]);
    session.dispose();
    expect(players[0].destroy).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    players[0].options.events?.onStateChange?.({ data: 1 });
    expect(callbacks.onStateChange).not.toHaveBeenCalled();
  });

  it("starts a restored track when Play is pressed before the iframe is ready", async () => {
    const { api, callbacks, players } = setup();
    const session = createYouTubeSession(() => Promise.resolve(api), callbacks);
    const loading = session.ensure();
    const playWhenReady = session.ensure().then(toggleYouTubePlayer);

    await Promise.resolve();
    players[0].options.events?.onReady?.();
    await loading;
    await playWhenReady;
    expect(players[0].playVideo).toHaveBeenCalledOnce();

    players[0].getPlayerState.mockReturnValue(1);
    toggleYouTubePlayer(players[0]);
    expect(players[0].pauseVideo).toHaveBeenCalledOnce();
    session.dispose();
  });

  it("does not create a player if the session ends before the API loads", async () => {
    const { api, callbacks, players } = setup();
    let resolveApi!: (value: YTNamespace) => void;
    const session = createYouTubeSession(() => new Promise((resolve) => { resolveApi = resolve; }), callbacks);
    const pending = session.ensure();
    const rejected = expect(pending).rejects.toThrow("Player session has ended.");
    session.dispose();
    resolveApi(api);
    await rejected;
    await Promise.resolve();
    expect(players).toHaveLength(0);
  });

  it("destroys a player that has not finished becoming ready", async () => {
    const { api, callbacks, players, remove } = setup();
    const session = createYouTubeSession(() => Promise.resolve(api), callbacks);
    const pending = session.ensure();
    const rejected = expect(pending).rejects.toThrow("Player session has ended.");
    await Promise.resolve();
    session.dispose();
    await rejected;
    expect(players[0].destroy).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    players[0].options.events?.onReady?.();
    expect(callbacks.onReady).not.toHaveBeenCalled();
  });

  it("removes the host and permits retry when player construction fails", async () => {
    const { api, callbacks, players, remove } = setup();
    class FailingPlayer extends api.Player {
      constructor(element: HTMLElement, options: Options) {
        super(element, options);
        throw new Error("Construction failed");
      }
    }
    let attempts = 0;
    const session = createYouTubeSession(() => {
      attempts += 1;
      return Promise.resolve(attempts === 1 ? { Player: FailingPlayer } : api);
    }, callbacks);
    await expect(session.ensure()).rejects.toThrow("Construction failed");
    expect(remove).toHaveBeenCalledOnce();
    const retry = session.ensure();
    await Promise.resolve();
    players[1].options.events?.onReady?.();
    await expect(retry).resolves.toBe(players[1]);
    session.dispose();
  });

  it("permits retry after synchronous API loader failure", async () => {
    const { api, callbacks, players } = setup();
    let attempts = 0;
    const session = createYouTubeSession(() => {
      attempts += 1;
      if (attempts === 1) throw new Error("API failed");
      return Promise.resolve(api);
    }, callbacks);
    await expect(session.ensure()).rejects.toThrow("API failed");
    const retry = session.ensure();
    await Promise.resolve();
    players[0].options.events?.onReady?.();
    await expect(retry).resolves.toBe(players[0]);
    session.dispose();
  });
});
