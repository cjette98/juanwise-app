// ─── Custom Quiz Questions: how big each quiz level is ───────────────────────
// A teacher can add up to 4 questions to a quiz level of their pack (7..10),
// and they count fully: unlocking, points, medals, trophies and totals. A
// level's size N is simply how many questions the content API returns for it
// (questions 1-6 plus the custom ones, which only exist as admin overrides).
// Jigsaw levels are always 6.
//
// Mirrors juanwise-be `src/shared/quiz-sizes.ts` exactly. Every function takes
// the sizes map and treats a missing entry as "no extras", so a caller that
// has none gets the pre-feature numbers (6 per level, 5,400 points, ...).
//
// Pure on purpose (no React, no Expo), so it can be unit-tested.

import {
  ACTIVITIES_PER_LEVEL,
  JIGSAW_TIME_BUDGET_SECONDS,
  LEVELS_PER_TYPE,
  POINTS_PER_ACTIVITY,
  QUIZ_TIME_BUDGET_SECONDS,
  type Trophy,
} from './game-limits';

/** The most questions a quiz level can have: 6 defaults and 4 custom ones. */
export const QUIZ_MAX_ACTIVITIES_PER_LEVEL = 10;

export const CATEGORY_KEYS = ['history', 'culture', 'geography', 'festival', 'national', 'heroes'] as const;

/** Keyed `"{category}_{level}"`; an absent key means the level has 6. */
export type QuizSizes = Readonly<Record<string, number>>;

export const NO_EXTRAS: QuizSizes = Object.freeze({});

export function quizSizeKey(category: string, level: number): string {
  return `${category}_${level}`;
}

/** N for one quiz level, clamped to 6..10. */
export function quizSize(sizes: QuizSizes | undefined, category: string, level: number): number {
  const n = sizes?.[quizSizeKey(category, level)] ?? ACTIVITIES_PER_LEVEL;
  return Math.min(QUIZ_MAX_ACTIVITIES_PER_LEVEL, Math.max(ACTIVITIES_PER_LEVEL, n));
}

/** How many activities a level of either game has. Jigsaw is always 6. */
export function levelSize(
  activityType: string,
  sizes: QuizSizes | undefined,
  category: string,
  level: number,
): number {
  return activityType === 'jigsaw' ? ACTIVITIES_PER_LEVEL : quizSize(sizes, category, level);
}

/**
 * Builds the map from a questions list (`GET .../questions`): each level's
 * size is how many distinct questions it returned. Only levels that differ
 * from 6 are kept, so an empty or partial list reads as "no extras".
 */
export function sizesFromQuestions(
  questions: Iterable<{ category: string; level: number; activityNum: number }>,
): QuizSizes {
  const seen = new Set<string>();
  const counts: Record<string, number> = {};
  for (const q of questions) {
    if (!Number.isInteger(q.activityNum) || q.activityNum < 1 || q.activityNum > QUIZ_MAX_ACTIVITIES_PER_LEVEL) continue;
    const id = `${q.category}_${q.level}_${q.activityNum}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const key = quizSizeKey(q.category, q.level);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const out: Record<string, number> = {};
  for (const [key, n] of Object.entries(counts)) {
    const clamped = Math.min(QUIZ_MAX_ACTIVITIES_PER_LEVEL, Math.max(ACTIVITIES_PER_LEVEL, n));
    if (clamped !== ACTIVITIES_PER_LEVEL) out[key] = clamped;
  }
  return out;
}

/** The level numbers of a quiz level, 1..N. */
export function activityNumbers(size: number): number[] {
  return Array.from({ length: size }, (_, i) => i + 1);
}

/** A level's points ceiling: 15 per activity (90 for a level of 6). */
export function levelMaxPoints(size: number): number {
  return POINTS_PER_ACTIVITY * size;
}

/** Quiz activities across the categories and levels in scope. */
export function totalQuizActivities(
  sizes: QuizSizes | undefined,
  scope: { category?: string; level?: number } = {},
): number {
  const categories = scope.category ? [scope.category] : [...CATEGORY_KEYS];
  const levels = scope.level !== undefined ? [scope.level] : activityNumbers(LEVELS_PER_TYPE);
  let total = 0;
  for (const category of categories) {
    for (const level of levels) total += quizSize(sizes, category, level);
  }
  return total;
}

export interface Ceilings {
  /** 15 per activity, every quiz and jigsaw activity in scope. */
  maxPoints: number;
  /** 60 s per activity, every quiz and jigsaw activity in scope. */
  maxTimeSec: number;
}

/**
 * The game's ceilings for a pack: 5,400 points and 21,600 s with no extras,
 * each custom question adding 15 points and 60 s. With `category`, one
 * category's share (900 points with no extras).
 */
export function ceilingsFor(sizes?: QuizSizes, category?: string): Ceilings {
  const quiz = totalQuizActivities(sizes, { category });
  const jigsaw = ACTIVITIES_PER_LEVEL * LEVELS_PER_TYPE * (category ? 1 : CATEGORY_KEYS.length);
  return {
    maxPoints: POINTS_PER_ACTIVITY * (quiz + jigsaw),
    maxTimeSec: QUIZ_TIME_BUDGET_SECONDS * quiz + JIGSAW_TIME_BUDGET_SECONDS * jigsaw,
  };
}

export interface TrophyTier {
  trophy: Exclude<Trophy, null>;
  minPoints: number;
  maxTimeSeconds: number;
  timeLabel: string;
}

function groupThousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** `≤ 7,200 sec (2 h)`; hours to one decimal when they are not whole. */
export function timeLimitLabel(seconds: number): string {
  const hours = Math.round((seconds / 3600) * 10) / 10;
  return `≤ ${groupThousands(seconds)} sec (${hours} h)`;
}

/**
 * Trophy thresholds for a pack, highest first: points are 1/2, 1/3 and 1/6 of
 * its maximum, time 1/3, 2/3 and all of its time ceiling — `TROPHY_TIERS` for
 * a pack with no extras.
 */
export function trophyTiersFor(sizes?: QuizSizes): TrophyTier[] {
  const { maxPoints, maxTimeSec } = ceilingsFor(sizes);
  const tier = (trophy: TrophyTier['trophy'], minPoints: number, maxTimeSeconds: number): TrophyTier => ({
    trophy,
    minPoints,
    maxTimeSeconds,
    timeLabel: timeLimitLabel(maxTimeSeconds),
  });
  return [
    tier('gold', maxPoints / 2, maxTimeSec / 3),
    tier('silver', maxPoints / 3, (maxTimeSec * 2) / 3),
    tier('bronze', maxPoints / 6, maxTimeSec),
  ];
}

/** Highest tier whose points and time are both met, as the server's `computeTrophy`. */
export function computeTrophy(points: number, timeUsedSec: number, sizes?: QuizSizes): Trophy {
  for (const tier of trophyTiersFor(sizes)) {
    if (points >= tier.minPoints && timeUsedSec <= tier.maxTimeSeconds) return tier.trophy;
  }
  return null;
}

export type LevelMedal = 'gold' | 'silver' | 'bronze' | null;

/**
 * A level's medal from its points: 75, 50 and 25 of 90 for a level of 6, the
 * same fractions (5/6, 5/9, 5/18) of a bigger level's ceiling.
 */
export function levelMedalForPoints(points: number, maxPoints: number): LevelMedal {
  // Cross-multiplied so the default level hits 75/50/25 exactly.
  if (points * 6 >= maxPoints * 5) return 'gold';
  if (points * 9 >= maxPoints * 5) return 'silver';
  if (points * 18 >= maxPoints * 5) return 'bronze';
  return null;
}

export type FirstAttemptPace = 'fast' | 'moderate' | 'slow';

/**
 * The Level Summary's learner classification from first-try passes: 5 or
 * more of 6 is fast, 3 or more moderate — the same fractions of a bigger
 * level (5/6 and 1/2).
 */
export function firstAttemptPace(correct: number, size: number): FirstAttemptPace {
  if (correct * 6 >= size * 5) return 'fast';
  if (correct * 2 >= size) return 'moderate';
  return 'slow';
}
