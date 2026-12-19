import type { DailyMix, DailyPlaylist } from "@/features/history";
import { DAILY_MIX_HISTORY_DAYS } from "@/shared/mixConstants";

export function topPickPlaylistsForDay(mixes: DailyMix[], day: string): DailyPlaylist[] {
  const mix = mixes.find((item) => item.day === day);
  if (!mix) return [];
  const singers = mix.singers ?? mix.basedOn;
  const labels = singers.length
    ? ["Your singers", "Because of your listening", "New in your languages", "Trending for you"]
    : ["New in your languages", "Trending for you"];
  return (mix.topPicks ?? []).map((songs, index) => ({
    name: labels[index] ?? "Top picks",
    songs,
  }));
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
