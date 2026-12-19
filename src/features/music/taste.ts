import { deleteDoc, doc, runTransaction } from "firebase/firestore";
import { db } from "@/services/firebase";
import type { Song } from "@/shared/types";
import { mixDay } from "@/features/history/mixDay";

export interface TasteProfile {
  artists: Record<string, number>;
  languages: Record<string, number>;
  searches: Record<string, number>;
  chosenArtists: string[];
  dailySongCounts: Record<string, Record<string, number>>;
  migratedActivityStats?: boolean;
  updatedAt: number;
}

export type TasteEvent =
  | { type: "listen"; song: Song; fromSearch?: boolean }
  | { type: "completed" | "like" | "playlist-add" | "skip"; song: Song }
  | { type: "search"; query: string };

export interface TasteMigrationData {
  topHeardArtists: string[];
  topSearches: string[];
}

export function emptyTaste(updatedAt = Date.now()): TasteProfile {
  return { artists: {}, languages: {}, searches: {}, chosenArtists: [], dailySongCounts: {}, updatedAt };
}

function normalise(name: string): string {
  const key = name.normalize("NFKC").toLowerCase().replace(/\s*-\s*topic$/i, "").replace(/\s*vevo$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return key === "a r rahman" ? "ar rahman" : key;
}

export function decayTaste(profile: TasteProfile, now = Date.now(), millisPerDay = 24 * 60 * 60_000): TasteProfile {
  const elapsedDays = Math.max(0, (now - profile.updatedAt) / millisPerDay);
  if (elapsedDays <= 0) return profile;
  const factor = Math.pow(0.9, elapsedDays);
  const artists = Object.fromEntries(Object.entries(profile.artists).map(([name, weight]) => [name, weight * factor]));
  for (const name of profile.chosenArtists ?? []) artists[name] = Math.max(5, artists[name] ?? 0);
  const languages = Object.fromEntries(Object.entries(profile.languages).map(([code, weight]) => [code, weight * factor]));
  const searches = Object.fromEntries(Object.entries(profile.searches ?? {}).map(([query, weight]) => [query, weight * factor]));
  return { ...profile, artists, languages, searches, updatedAt: now };
}

export function applyTaste(profile: TasteProfile, update: {
  artist?: string;
  language?: string;
  query?: string;
  weight: number;
}, now = Date.now()): TasteProfile {
  const decayed = decayTaste(profile, now);
  const artists = { ...decayed.artists };
  const languages = { ...decayed.languages };
  const searches = { ...decayed.searches };
  if (update.artist) artists[update.artist] = (artists[update.artist] ?? 0) + update.weight;
  if (update.language) languages[update.language] = (languages[update.language] ?? 0) + update.weight;
  if (update.query) searches[update.query] = (searches[update.query] ?? 0) + update.weight;
  for (const chosen of decayed.chosenArtists) artists[chosen] = Math.max(5, artists[chosen] ?? 0);
  const topArtists = Object.entries(artists).sort((a, b) => b[1] - a[1]).slice(0, 50);
  return { ...decayed, artists: Object.fromEntries(topArtists), languages, searches, updatedAt: now };
}

export function applyTasteEvent(profile: TasteProfile, event: TasteEvent, now = Date.now()): TasteProfile {
  const day = mixDay(new Date(now));
  const counts = { ...(profile.dailySongCounts[day] ?? {}) };
  let next = decayTaste(profile, now);

  if (event.type === "search") {
    const query = normalise(event.query);
    if (!query) return next;
    return applyTaste(next, { query, weight: 1 }, now);
  }

  const songKey = event.song.videoId || event.song.id;
  if ((counts[songKey] ?? 0) >= 3) return next;
  counts[songKey] = (counts[songKey] ?? 0) + 1;
  const dailySongCounts = Object.fromEntries(
    Object.entries(next.dailySongCounts).filter(([key]) => key >= day).concat([[day, counts]]),
  );
  const weight = event.type === "listen"
    ? 2 + (event.fromSearch ? 3 : 0)
    : event.type === "completed" || event.type === "like" ? 3
      : event.type === "playlist-add" ? 2 : -1;
  next = applyTaste(next, {
    artist: normalise(event.song.artist) || undefined,
    language: event.song.language,
    weight,
  }, now);
  return { ...next, dailySongCounts, updatedAt: now };
}

export function migrateOfflineActivity(
  profile: TasteProfile,
  activity: TasteMigrationData,
  now = Date.now(),
): TasteProfile {
  if (profile.migratedActivityStats) return profile;
  const artists = { ...profile.artists };
  const searches = { ...profile.searches };
  activity.topHeardArtists.forEach((name) => {
    const key = normalise(name);
    if (key) artists[key] = (artists[key] ?? 0) + 2;
  });
  activity.topSearches.forEach((query) => {
    const key = normalise(query);
    if (key) searches[key] = (searches[key] ?? 0) + 1;
  });
  return {
    ...profile,
    artists: Object.fromEntries(Object.entries(artists).sort((left, right) => right[1] - left[1]).slice(0, 50)),
    searches,
    migratedActivityStats: true,
    updatedAt: now,
  };
}

function readProfile(value: unknown): TasteProfile {
  if (!value || typeof value !== "object") return emptyTaste();
  const raw = value as Partial<TasteProfile>;
  return {
    ...emptyTaste(typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now()),
    ...raw,
    artists: raw.artists && typeof raw.artists === "object" ? raw.artists : {},
    languages: raw.languages && typeof raw.languages === "object" ? raw.languages : {},
    searches: raw.searches && typeof raw.searches === "object" ? raw.searches : {},
    chosenArtists: Array.isArray(raw.chosenArtists) ? raw.chosenArtists : [],
    dailySongCounts: raw.dailySongCounts && typeof raw.dailySongCounts === "object" ? raw.dailySongCounts : {},
  };
}

export async function recordTasteEvent(uid: string, event: TasteEvent, now = Date.now()): Promise<void> {
  if (!uid) return;
  const ref = doc(db, "users", uid, "recommendationData", "taste");
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    const updated = applyTasteEvent(readProfile(snapshot.data()), event, now);
    transaction.set(ref, updated, { merge: true });
  });
}

export async function setChosenSingerTaste(uid: string, singerNames: string[], now = Date.now()): Promise<void> {
  if (!uid) return;
  const ref = doc(db, "users", uid, "recommendationData", "taste");
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    const profile = decayTaste(readProfile(snapshot.data()), now);
    const chosenArtists = [...new Set(singerNames.map(normalise).filter(Boolean))];
    const artists = { ...profile.artists };
    for (const name of chosenArtists) artists[name] = Math.max(5, artists[name] ?? 0);
    transaction.set(ref, { ...profile, artists, chosenArtists, updatedAt: now }, { merge: true });
  });
}

export async function migrateActivityStatsToTaste(uid: string, activity: TasteMigrationData, now = Date.now()): Promise<boolean> {
  if (!uid) return false;
  const ref = doc(db, "users", uid, "recommendationData", "taste");
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    const profile = readProfile(snapshot.data());
    if (profile.migratedActivityStats) return false;
    transaction.set(ref, migrateOfflineActivity(profile, activity, now), { merge: true });
    return true;
  });
}

export async function clearTaste(uid: string): Promise<void> {
  if (!uid) return;
  await deleteDoc(doc(db, "users", uid, "recommendationData", "taste"));
}
