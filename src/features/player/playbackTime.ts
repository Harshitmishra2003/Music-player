const RESUME_END_GUARD_SECONDS = 10;

export function restoredPlaybackTime(savedTime: number, duration?: number): number {
  if (!Number.isFinite(savedTime) || savedTime <= 0) return 0;
  if (duration && Number.isFinite(duration) &&
      savedTime >= duration - RESUME_END_GUARD_SECONDS) return 0;
  return savedTime;
}
