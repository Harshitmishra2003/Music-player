import { afterEach, describe, expect, it, vi } from "vitest";
import { toggleFullscreen } from "./fullscreen";

afterEach(() => vi.unstubAllGlobals());

describe("full screen", () => {
  it("requests full screen for the application", async () => {
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("document", { fullscreenElement: null, documentElement: { requestFullscreen } });
    await toggleFullscreen();
    expect(requestFullscreen).toHaveBeenCalledOnce();
  });

  it("exits full screen when already active", async () => {
    const exitFullscreen = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("document", { fullscreenElement: {}, exitFullscreen });
    await toggleFullscreen();
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });

  it("propagates full-screen errors", async () => {
    vi.stubGlobal("document", { fullscreenElement: null, documentElement: { requestFullscreen: vi.fn().mockRejectedValue(new Error("denied")) } });
    await expect(toggleFullscreen()).rejects.toThrow("denied");
  });
});
