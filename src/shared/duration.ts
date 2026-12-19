import type { Song } from "@/shared/types";

export const MIN_SONG_DURATION_SECONDS = 90;
export const MAX_SONG_DURATION_SECONDS = 8 * 60;

export function isSongDurationAllowed(duration: number | undefined): boolean {
  return duration !== undefined && Number.isFinite(duration) &&
    duration >= MIN_SONG_DURATION_SECONDS && duration <= MAX_SONG_DURATION_SECONDS;
}

export function isAllowedTrack(song: Song): boolean {
  return song.source === "local" || isSongDurationAllowed(song.duration);
}
