import type { DailyMix, DailyPlaylist } from "@/features/history";

export function topPickPlaylistsForDay(mixes: DailyMix[], day: string): DailyPlaylist[] {
  const mix = mixes.find((item) => item.day === day);
  if (!mix) return [];
  const singers = mix.singers ?? mix.basedOn;
  const labels = singers.length
    ? ["Your singers today", "Because of your listening", "New in your languages", "Trending for you"]
    : ["New in your languages", "Trending for you"];
  return (mix.topPicks ?? []).map((songs, index) => ({
    name: labels[index] ?? "Top picks",
    songs,
  }));
}
