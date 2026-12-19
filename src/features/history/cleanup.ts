import { collection, getDocs, writeBatch } from "firebase/firestore";
import { db } from "@/services/firebase";
import { mixDay, mixWeekStart } from "./mixDay";
import { localDay } from "./day";
import { DAILY_MIX_HISTORY_DAYS, WEEKLY_MIX_HISTORY_COUNT } from "@/shared/mixConstants";

const RETENTION_MS = 15 * 24 * 60 * 60_000;

export interface CleanupSnapshot {
  history: Array<{ id: string; playedAt?: number; day?: string }>;
  dailyMixes: string[];
  weeklyMixes: string[];
  stats: string[];
}

export interface CleanupPlan {
  history: string[];
  dailyMixes: string[];
  weeklyMixes: string[];
  stats: string[];
}

export function getCleanupPlan(snapshot: CleanupSnapshot, today: string, now = Date.now()): CleanupPlan {
  const currentWeek = mixWeekStart(new Date(`${today}T12:00:00`));
  const cutoff = now - RETENTION_MS;
  const cutoffDay = localDay(new Date(cutoff));
  const keepDailyMixes = new Set(Array.from({ length: DAILY_MIX_HISTORY_DAYS }, (_, index) => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - index);
    return mixDay(date);
  }));
  const keepWeeklyMixes = new Set(Array.from({ length: WEEKLY_MIX_HISTORY_COUNT }, (_, index) => {
    const date = new Date(`${currentWeek}T12:00:00`);
    date.setDate(date.getDate() - index * 7);
    return mixWeekStart(date);
  }));
  const keepStats = new Set(Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - index);
    return mixDay(date);
  }));
  return {
    history: snapshot.history.filter((entry) =>
      typeof entry.playedAt === "number" ? entry.playedAt < cutoff :
        typeof entry.day !== "string" || entry.day < cutoffDay).map(({ id }) => id),
    dailyMixes: snapshot.dailyMixes.filter((day) => !keepDailyMixes.has(day)),
    weeklyMixes: snapshot.weeklyMixes.filter((week) => !keepWeeklyMixes.has(week)),
    stats: snapshot.stats.filter((day) => !keepStats.has(day)),
  };
}

export async function cleanupOldMusicData(uid: string, today: string, now = Date.now()): Promise<void> {
  if (!uid) return;
  const marker = `musicplayer:last-cleanup:${uid}`;
  try {
    if (localStorage.getItem(marker) === today) return;
  } catch (error) {
    console.warn("Could not read cleanup marker:", error);
  }

  const [historySnapshot, dailySnapshot, weeklySnapshot, statsSnapshot] = await Promise.all([
    getDocs(collection(db, "users", uid, "listeningHistory")),
    getDocs(collection(db, "users", uid, "dailyMixes")),
    getDocs(collection(db, "users", uid, "weeklyMixes")),
    getDocs(collection(db, "users", uid, "stats")),
  ]);
  const plan = getCleanupPlan({
    history: historySnapshot.docs.map((entry) => {
      const data = entry.data();
      return {
        id: entry.id,
        ...(typeof data.playedAt === "number" ? { playedAt: data.playedAt } : {}),
        ...(typeof data.day === "string" ? { day: data.day } : {}),
      };
    }),
    dailyMixes: dailySnapshot.docs.map((entry) => entry.id),
    weeklyMixes: weeklySnapshot.docs.map((entry) => entry.id),
    stats: statsSnapshot.docs.map((entry) => entry.id),
  }, today, now);
  const staleDocs = [
    ...historySnapshot.docs.filter((entry) => plan.history.includes(entry.id)),
    ...dailySnapshot.docs.filter((entry) => plan.dailyMixes.includes(entry.id)),
    ...weeklySnapshot.docs.filter((entry) => plan.weeklyMixes.includes(entry.id)),
    ...statsSnapshot.docs.filter((entry) => plan.stats.includes(entry.id)),
  ];
  if (staleDocs.length > 500) throw new Error("Too many expired records for one Firestore cleanup batch.");
  if (staleDocs.length) {
    const batch = writeBatch(db);
    staleDocs.forEach((entry) => batch.delete(entry.ref));
    await batch.commit();
  }
  try {
    localStorage.setItem(marker, today);
  } catch (error) {
    console.warn("Could not save cleanup marker:", error);
  }
}
