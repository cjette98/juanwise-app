/**
 * Pure attempt rules, mirroring juanwise-be `progress-rules.ts` and
 * `attempt-points.ts` so the Activity List can react the instant an attempt
 * ends. The server stays the authority; `refresh()` reconciles afterwards.
 */
export const MAX_ATTEMPTS = 3;

const ACTIVITIES_PER_LEVEL = 6;
const MAX_LEVEL = 5;

/**
 * The client's reference sheet (Correction 1, F4), as juanwise-be
 * `results/scoring.ts` scores it (Correction 3, #1): a pass earns points by
 * finish time, less the last failed try's deduction on a retry (2nd try -5,
 * 3rd try -10), never below 5, and that is the activity's whole worth. Each
 * failed try is stored as its deduction (-5, -10, -10), which counts only if
 * the activity is never passed. Stars are the lower of the time stars and the
 * points stars.
 */
export const TIME_WINDOWS = [
  { maxSec: 20, points: 15, stars: 3 },
  { maxSec: 40, points: 10, stars: 2 },
  { maxSec: 60, points: 5, stars: 1 },
] as const;
export const FAILED_TRY_DEDUCTIONS = [5, 10, 10] as const;
export const MIN_PASS_POINTS = 5;

/** What failed try `attemptSeq` (1-based) takes off the total. */
export function deductionFor(attemptSeq: number): number {
  const index = Math.min(Math.max(attemptSeq, 1), FAILED_TRY_DEDUCTIONS.length) - 1;
  return FAILED_TRY_DEDUCTIONS[index];
}

/** Points and stars for a pass that took `timeUsed` seconds on try `attemptSeq`. */
export function scorePass(timeUsed: number, attemptSeq: number): { points: number; stars: 1 | 2 | 3 } {
  const window = TIME_WINDOWS.find((w) => timeUsed <= w.maxSec) ?? TIME_WINDOWS[TIME_WINDOWS.length - 1];
  const retryDeduction = attemptSeq > 1 ? deductionFor(attemptSeq - 1) : 0;
  const points = Math.max(MIN_PASS_POINTS, window.points - retryDeduction);
  const pointStars = points >= 15 ? 3 : points >= 10 ? 2 : 1;
  return { points, stars: Math.min(window.stars, pointStars) as 1 | 2 | 3 };
}

export type SlotStatus = 'open' | 'passed' | 'exhausted';

export function slotStatus(passed: boolean, attemptsUsed: number): SlotStatus {
  if (passed) return 'passed';
  return attemptsUsed >= MAX_ATTEMPTS ? 'exhausted' : 'open';
}

export function triesLeft(attemptsUsed: number): number {
  return Math.max(0, MAX_ATTEMPTS - attemptsUsed);
}

interface SlotKey {
  category: string;
  activityType: string;
  level: number;
  activityNum: number;
}

/** The attempt number the next try on `slot` will be: matching rows (cached or pending) + 1. */
export function nextAttemptSeq(existing: SlotKey[], slot: SlotKey): number {
  const used = existing.filter(
    (r) =>
      r.category === slot.category &&
      r.activityType === slot.activityType &&
      r.level === slot.level &&
      r.activityNum === slot.activityNum,
  ).length;
  return used + 1;
}

/** A level's slot, as the server writes it: `"{level}_{activityNum}"`. */
export type SlotMarker = string;

export const slotMarker = (level: number, activityNum: number): SlotMarker => `${level}_${activityNum}`;

/** `"3_4"` → `{ level: 3, activityNum: 4 }`; null for anything else. */
export function parseSlotMarker(marker: string): { level: number; activityNum: number } | null {
  const parts = marker.split('_');
  if (parts.length !== 2) return null;
  const [level, activityNum] = parts.map(Number);
  if (!Number.isInteger(level) || !Number.isInteger(activityNum) || level < 1 || activityNum < 1) return null;
  return { level, activityNum };
}

/** The activity numbers of `level` among `markers`, ascending, each once. */
export function activitiesInLevel(markers: SlotMarker[], level: number): number[] {
  const out = new Set<number>();
  for (const marker of markers) {
    const slot = parseSlotMarker(marker);
    if (slot && slot.level === level) out.add(slot.activityNum);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Per-level activity counts for one track, keyed by level. A level left out
 * has 6; a quiz level with custom questions has its N (see
 * `results/lib/quiz-sizes.ts`).
 */
export type LevelSizes = Readonly<Partial<Record<number, number>>>;

/**
 * One track's progress, mirroring the server's `ProgressTrack`. Slots are
 * `"{level}_{activityNum}"` markers — the encoding the server already uses —
 * so a quiz level's 7th-10th custom question never collides with the next
 * level's first, as the old `(level - 1) * 6 + n` ids would.
 */
export interface LocalTrack {
  unlockedLevel: number;
  completed: SlotMarker[];
  failed: SlotMarker[];
  /** Subset of failed: all attempts used, never passed. */
  exhausted: SlotMarker[];
  /** marker -> attempts used */
  attempts: Record<SlotMarker, number>;
}

/**
 * Whether a cached track is in the current shape. Tracks cached by older
 * builds held numeric ids; those are dropped and refetched, never decoded.
 */
export function isLocalTrack(value: unknown): value is LocalTrack {
  if (!value || typeof value !== 'object') return false;
  const t = value as Partial<LocalTrack>;
  const markers = (list: unknown) => Array.isArray(list) && list.every((m) => typeof m === 'string');
  return (
    typeof t.unlockedLevel === 'number' &&
    markers(t.completed) &&
    markers(t.failed) &&
    markers(t.exhausted) &&
    !!t.attempts &&
    typeof t.attempts === 'object'
  );
}

/**
 * Mirrors the server's `applyOutcome`: a level opens once all of its
 * activities — 6, or a quiz level's N — are completed or exhausted.
 */
export function applyAttemptToTrack(
  track: LocalTrack,
  level: number,
  activityNum: number,
  passed: boolean,
  attemptSeq: number,
  levelSizes: LevelSizes = {},
): LocalTrack {
  const sizeOf = (lvl: number) => levelSizes[lvl] ?? ACTIVITIES_PER_LEVEL;
  const id = slotMarker(level, activityNum);
  let completed = track.completed;
  let failed = track.failed;
  let exhausted = track.exhausted;

  if (passed) {
    if (!completed.includes(id)) completed = [...completed, id];
    failed = failed.filter((x) => x !== id);
    exhausted = exhausted.filter((x) => x !== id);
  } else if (!completed.includes(id)) {
    // A failed retry never revokes a pass that was already earned.
    if (!failed.includes(id)) failed = [...failed, id];
    if (attemptSeq >= MAX_ATTEMPTS && !exhausted.includes(id)) exhausted = [...exhausted, id];
  }

  // Walk up from level 1 while every slot is completed or exhausted. Only
  // slots inside the level count: a marker beyond N (a custom question since
  // removed) must not stand in for one that is still there.
  const perLevel = new Map<number, number>();
  for (const marker of new Set([...completed, ...exhausted])) {
    const slot = parseSlotMarker(marker);
    if (!slot || slot.activityNum > sizeOf(slot.level)) continue;
    perLevel.set(slot.level, (perLevel.get(slot.level) ?? 0) + 1);
  }

  let unlocked = 1;
  while (unlocked < MAX_LEVEL && (perLevel.get(unlocked) ?? 0) >= sizeOf(unlocked)) unlocked += 1;
  unlocked = Math.min(Math.max(unlocked, track.unlockedLevel), MAX_LEVEL);

  return {
    unlockedLevel: unlocked,
    completed,
    failed,
    exhausted,
    attempts: { ...track.attempts, [id]: Math.max(track.attempts[id] ?? 0, attemptSeq) },
  };
}
