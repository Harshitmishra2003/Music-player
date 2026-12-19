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
  description?: string;
  language?: string;
  kind?: "song" | "short";
  artistChannelType?: "topic" | "vevo" | "other";
}

export type LanguageCode = string;

export interface Singer {
  id: string;
  name: string;
  language: LanguageCode;
  thumbnail?: string;
  channelId?: string;
}

export interface UserPreferences {
  languages: LanguageCode[];
  singers: Singer[];
  region?: string;
  onboardingDone: boolean;
  updatedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  userId: string;
  kind?: "liked" | "user";
  songs: Song[];
  createdAt?: number;
}
