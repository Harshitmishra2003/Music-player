export interface TasteProfile {
  artists: Record<string, number>;
  languages: Record<string, number>;
  updatedAt: number;
}

export function emptyTaste(updatedAt = Date.now()): TasteProfile {
  return { artists: {}, languages: {}, updatedAt };
}

export function decayTaste(profile: TasteProfile, now = Date.now(), millisPerDay = 24 * 60 * 60_000): TasteProfile {
  const elapsedDays = Math.max(0, (now - profile.updatedAt) / millisPerDay);
  if (elapsedDays <= 0) return profile;
  const factor = Math.pow(0.9, elapsedDays);
  const artists = Object.fromEntries(Object.entries(profile.artists).map(([name, weight]) => [name, weight * factor]));
  const languages = Object.fromEntries(Object.entries(profile.languages).map(([code, weight]) => [code, weight * factor]));
  return { artists, languages, updatedAt: now };
}

export function applyTaste(profile: TasteProfile, update: {
  artist?: string;
  language?: string;
  weight: number;
}, now = Date.now()): TasteProfile {
  const decayed = decayTaste(profile, now);
  const artists = { ...decayed.artists };
  const languages = { ...decayed.languages };
  if (update.artist) artists[update.artist] = (artists[update.artist] ?? 0) + update.weight;
  if (update.language) languages[update.language] = (languages[update.language] ?? 0) + update.weight;
  const topArtists = Object.entries(artists).sort((a, b) => b[1] - a[1]).slice(0, 50);
  return { artists: Object.fromEntries(topArtists), languages, updatedAt: now };
}
