export interface Song {
  /** Stable unique id: "yt:<videoId>" for YouTube, "local:<name>:<size>" for files. */
  id: string;
  title: string;
  artist: string;
  source: "youtube" | "local";
  videoId?: string;
  /** Object URL (local files only; only valid for the current browser session). */
  src?: string;
  thumbnail?: string;
  /** Seconds, when known. */
  duration?: number;
}

export interface Playlist {
  id: string;
  name: string;
  userId: string;
  kind?: "liked" | "user";
  songs: Song[];
  createdAt?: number;
}
