import { useEffect, useState } from "react";

export const MIX_DAY_START = { hour: 4, minute: 30 };

export function mixDay(now = new Date()): string {
  const date = new Date(now);
  if (date.getHours() < MIX_DAY_START.hour ||
      (date.getHours() === MIX_DAY_START.hour && date.getMinutes() < MIX_DAY_START.minute)) {
    date.setDate(date.getDate() - 1);
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function nextMixBoundary(now = new Date()): number {
  const boundary = new Date(now);
  boundary.setHours(MIX_DAY_START.hour, MIX_DAY_START.minute, 0, 0);
  if (boundary.getTime() <= now.getTime()) boundary.setDate(boundary.getDate() + 1);
  return boundary.getTime();
}

export function mixWeekStart(now = new Date()): string {
  const date = new Date(`${mixDay(now)}T12:00:00`);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function useMixDay(): string {
  const [day, setDay] = useState(() => mixDay());

  useEffect(() => {
    let timer = 0;
    const check = () => {
      const current = mixDay();
      setDay((previous) => previous === current ? previous : current);
      window.clearTimeout(timer);
      timer = window.setTimeout(check, Math.max(1, nextMixBoundary() - Date.now()));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") check();
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return day;
}
