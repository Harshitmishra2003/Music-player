import type { Song } from "@/shared/types";

export const cleanSong = (song: Song): Song => JSON.parse(JSON.stringify(song));

export function toggleLikedSongs(songs: Song[], song: Song): Song[] {
  const liked = songs.some((item) => item.id === song.id);
  return (liked ? songs.filter((item) => item.id !== song.id) : [...songs, song]).map(cleanSong);
}

export function likedSaveErrorMessage(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "permission-denied") return "Couldn't save Liked songs: Firestore permissions blocked the request.";
  if (code === "unauthenticated") return "Your session could not be verified. Sign out and sign in again.";
  if (code === "unavailable") return "Couldn't save Liked songs. Check your connection and try again.";
  return "Couldn't save Liked songs. Please try again.";
}
