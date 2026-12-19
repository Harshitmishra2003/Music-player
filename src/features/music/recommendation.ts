import type { Song } from "@/shared/types";
import { isSongDurationAllowed } from "@/shared/duration";

export interface Recommendation {
  id: string;
  name: string;
  songs: Song[];
  reason?: string;
}

export function isRecommendation(value: unknown): value is Recommendation {
  if (!value || typeof value !== "object" || !("id" in value) || !("name" in value) || !("songs" in value)) return false;
  return typeof value.id === "string" && typeof value.name === "string" &&
    Array.isArray(value.songs) && value.songs.length > 0 && value.songs.every((song: unknown) =>
      !!song && typeof song === "object" && "id" in song && typeof song.id === "string" &&
      "title" in song && typeof song.title === "string" && "artist" in song && typeof song.artist === "string" &&
      "source" in song && song.source === "youtube" && "videoId" in song && typeof song.videoId === "string" &&
      "duration" in song && typeof song.duration === "number" && isSongDurationAllowed(song.duration));
}
