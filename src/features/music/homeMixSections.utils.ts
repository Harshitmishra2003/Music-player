import type { DailyMix, DailyPlaylist } from "@/features/history";
import { DAILY_MIX_HISTORY_DAYS, TOP_PICKS_SONG_COUNT } from "@/shared/mixConstants";

export function topPickPlaylistsForDay(mixes: DailyMix[], day: string): DailyPlaylist[] {
  const mix = mixes.find((item) => item.day === day);
  if (!mix) return [];
  const songs = mix.topPicks?.flat().slice(0, TOP_PICKS_SONG_COUNT) ?? [];
  return songs.length === TOP_PICKS_SONG_COUNT ? [{ name: "Top picks", songs }] : [];
}

export function topPicksArchiveEntries(
  mixes: DailyMix[],
  limit = DAILY_MIX_HISTORY_DAYS,
): Array<{ day: string; playlist: DailyPlaylist }> {
  return [...mixes]
    .sort((left, right) => right.day.localeCompare(left.day))
    .slice(0, limit)
    .flatMap((mix) => {
      const playlist = topPickPlaylistsForDay([mix], mix.day)[0];
      return playlist ? [{ day: mix.day, playlist }] : [];
    });
}

export function dailyMixArchiveEntries(
  mixes: DailyMix[],
  limit = DAILY_MIX_HISTORY_DAYS,
): Array<{ day: string; playlist: DailyPlaylist }> {
  return [...mixes]
    .sort((left, right) => right.day.localeCompare(left.day))
    .slice(0, limit)
    .flatMap((mix) => {
      const playlist = mix.playlists?.[0];
      return playlist ? [{ day: mix.day, playlist }] : [];
    });
}
