import { describe, expect, it } from 'vitest';
import {
  activityNumbers,
  ceilingsFor,
  computeTrophy,
  firstAttemptPace,
  levelMaxPoints,
  levelMedalForPoints,
  levelSize,
  quizSize,
  sizesFromQuestions,
  timeLimitLabel,
  totalQuizActivities,
  trophyTiersFor,
} from './quiz-sizes';
import { COMBINED_MAX_POINTS, COMBINED_MAX_TIME_SECONDS, TROPHY_TIERS } from './game-limits';

const level = (category: string, lvl: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ category, level: lvl, activityNum: i + 1 }));

describe('quiz sizes', () => {
  it('reads each level size from the questions list, keeping only levels with extras', () => {
    const sizes = sizesFromQuestions([...level('history', 1, 8), ...level('history', 2, 6), ...level('culture', 3, 10)]);
    expect(sizes).toEqual({ history_1: 8, culture_3: 10 });
    expect(quizSize(sizes, 'history', 1)).toBe(8);
    expect(quizSize(sizes, 'history', 2)).toBe(6);
    expect(quizSize(sizes, 'heroes', 5)).toBe(6);
  });

  it('ignores duplicates and numbers outside 1..10', () => {
    const sizes = sizesFromQuestions([
      ...level('history', 1, 7),
      { category: 'history', level: 1, activityNum: 7 },
      { category: 'history', level: 1, activityNum: 11 },
    ]);
    expect(sizes).toEqual({ history_1: 7 });
  });

  it('defaults to 6 and clamps to 6..10', () => {
    expect(quizSize(undefined, 'history', 1)).toBe(6);
    expect(quizSize({}, 'history', 1)).toBe(6);
    expect(quizSize({ history_1: 3 }, 'history', 1)).toBe(6);
    expect(quizSize({ history_1: 14 }, 'history', 1)).toBe(10);
    expect(sizesFromQuestions(level('history', 1, 3))).toEqual({});
  });

  it('keeps jigsaw levels at 6 whatever the quiz sizes', () => {
    expect(levelSize('jigsaw', { history_1: 9 }, 'history', 1)).toBe(6);
    expect(levelSize('quiz', { history_1: 9 }, 'history', 1)).toBe(9);
  });

  it('lists a level’s activity numbers and its points ceiling', () => {
    expect(activityNumbers(7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(levelMaxPoints(6)).toBe(90);
    expect(levelMaxPoints(10)).toBe(150);
  });

  it('counts quiz activities by scope', () => {
    const sizes = { history_1: 8, culture_2: 7 };
    expect(totalQuizActivities(undefined)).toBe(180);
    expect(totalQuizActivities(sizes)).toBe(183);
    expect(totalQuizActivities(sizes, { category: 'history' })).toBe(32);
    expect(totalQuizActivities(sizes, { category: 'history', level: 1 })).toBe(8);
  });

  it('matches the default ceilings with no extras and adds 15 pts / 60 s per extra', () => {
    expect(ceilingsFor()).toEqual({ maxPoints: COMBINED_MAX_POINTS, maxTimeSec: COMBINED_MAX_TIME_SECONDS });
    expect(ceilingsFor({ history_1: 8 })).toEqual({ maxPoints: 5430, maxTimeSec: 21720 });
    expect(ceilingsFor(undefined, 'history')).toEqual({ maxPoints: 900, maxTimeSec: 3600 });
    expect(ceilingsFor({ history_1: 8 }, 'history').maxPoints).toBe(930);
    expect(ceilingsFor({ history_1: 8 }, 'culture').maxPoints).toBe(900);
  });

  it('gives the default trophy tiers with no extras and scales them with extras', () => {
    expect(trophyTiersFor()).toEqual(TROPHY_TIERS.map(({ label: _label, ...rest }) => rest));
    const tiers = trophyTiersFor({ history_1: 8 });
    expect(tiers.map((t) => [t.trophy, t.minPoints, t.maxTimeSeconds])).toEqual([
      ['gold', 2715, 7240],
      ['silver', 1810, 14480],
      ['bronze', 905, 21720],
    ]);
  });

  it('labels a time limit in seconds and hours', () => {
    expect(timeLimitLabel(7200)).toBe('≤ 7,200 sec (2 h)');
    expect(timeLimitLabel(7240)).toBe('≤ 7,240 sec (2 h)');
    expect(timeLimitLabel(9000)).toBe('≤ 9,000 sec (2.5 h)');
  });

  it('awards a trophy against the pack tiers', () => {
    expect(computeTrophy(2700, 7200)).toBe('gold');
    expect(computeTrophy(2700, 7200, { history_1: 8 })).toBe('silver');
    expect(computeTrophy(899, 100)).toBe(null);
  });

  it('scales the level medal thresholds with the level ceiling', () => {
    expect(levelMedalForPoints(75, 90)).toBe('gold');
    expect(levelMedalForPoints(74, 90)).toBe('silver');
    expect(levelMedalForPoints(50, 90)).toBe('silver');
    expect(levelMedalForPoints(25, 90)).toBe('bronze');
    expect(levelMedalForPoints(24, 90)).toBe(null);
    // A level of 8: 120 points, gold at 100.
    expect(levelMedalForPoints(99, 120)).toBe('silver');
    expect(levelMedalForPoints(100, 120)).toBe('gold');
  });

  it('classifies first-try passes by the same fractions of a bigger level', () => {
    expect([6, 5, 4, 3, 2].map((c) => firstAttemptPace(c, 6))).toEqual(['fast', 'fast', 'moderate', 'moderate', 'slow']);
    // A level of 8: fast from 7 (5/6 of 8 is 6.7), moderate from 4.
    expect([8, 7, 6, 4, 3].map((c) => firstAttemptPace(c, 8))).toEqual(['fast', 'fast', 'moderate', 'moderate', 'slow']);
  });
});
