import { describe, expect, it } from 'vitest';
import {
  activitiesInLevel,
  applyAttemptToTrack,
  deductionFor,
  isLocalTrack,
  nextAttemptSeq,
  parseSlotMarker,
  scorePass,
  slotMarker,
  slotStatus,
  triesLeft,
  type LocalTrack,
} from './attempt-rules';

const empty: LocalTrack = { unlockedLevel: 1, completed: [], failed: [], exhausted: [], attempts: {} };

describe('scorePass / deductionFor (Correction 3, #1)', () => {
  // As juanwise-be scores it: the time window, less the last failure's
  // deduction on a retry, never below 5. Fail, fail, correct is 15 - 10 = 5.
  it.each([
    [18, 1, 15, 3],
    [37, 1, 10, 2],
    [55, 1, 5, 1],
    [18, 2, 10, 2],
    [37, 2, 5, 1],
    [55, 2, 5, 1],
    [18, 3, 5, 1],
    [55, 3, 5, 1],
  ])('a pass in %is on try %i: %i points, %i stars', (time, seq, points, stars) => {
    expect(scorePass(time, seq)).toEqual({ points, stars });
  });

  it('deducts 5 for the first failed try and 10 for the second and third', () => {
    expect([1, 2, 3].map(deductionFor)).toEqual([5, 10, 10]);
  });
});

describe('slotStatus / triesLeft', () => {
  it('derives the slot state', () => {
    expect(slotStatus(false, 3)).toBe('exhausted');
    expect(slotStatus(true, 1)).toBe('passed');
    expect(slotStatus(false, 2)).toBe('open');
    expect(triesLeft(1)).toBe(2);
    expect(triesLeft(5)).toBe(0);
  });
});

describe('applyAttemptToTrack', () => {
  const l1 = (...nums: number[]) => nums.map((n) => `1_${n}`);

  it('unlocks the next level when the 3rd fail exhausts the last slot', () => {
    const track: LocalTrack = { ...empty, completed: l1(1, 2, 3, 4, 5), attempts: { '1_6': 2 }, failed: ['1_6'] };
    const next = applyAttemptToTrack(track, 1, 6, false, 3);
    expect(next.exhausted).toEqual(['1_6']);
    expect(next.unlockedLevel).toBe(2);
    expect(next.attempts['1_6']).toBe(3);
  });

  it('does not unlock on a non-exhausting fail', () => {
    const track: LocalTrack = { ...empty, completed: l1(1, 2, 3, 4, 5) };
    const next = applyAttemptToTrack(track, 1, 6, false, 1);
    expect(next.unlockedLevel).toBe(1);
    expect(next.failed).toEqual(['1_6']);
    expect(next.exhausted).toEqual([]);
  });

  it('keeps a completed slot completed after a later fail', () => {
    const track: LocalTrack = { ...empty, completed: ['1_1'], attempts: { '1_1': 1 } };
    const next = applyAttemptToTrack(track, 1, 1, false, 2);
    expect(next.completed).toEqual(['1_1']);
    expect(next.failed).toEqual([]);
    expect(next.exhausted).toEqual([]);
  });

  it('a pass clears failed/exhausted and never regresses the unlock', () => {
    const track: LocalTrack = { unlockedLevel: 3, completed: [], failed: ['1_2'], exhausted: [], attempts: { '1_2': 1 } };
    const next = applyAttemptToTrack(track, 1, 2, true, 2);
    expect(next.completed).toEqual(['1_2']);
    expect(next.failed).toEqual([]);
    expect(next.unlockedLevel).toBe(3);
    expect(next.attempts['1_2']).toBe(2);
  });

  it('caps the unlock at level 5', () => {
    const track: LocalTrack = { ...empty, unlockedLevel: 5, completed: ['5_1', '5_2', '5_3', '5_4', '5_5'] };
    const next = applyAttemptToTrack(track, 5, 6, true, 1);
    expect(next.unlockedLevel).toBe(5);
  });

  describe('with custom quiz questions', () => {
    it('keeps a level of 8 shut until all 8 are finished', () => {
      const track: LocalTrack = { ...empty, completed: l1(1, 2, 3, 4, 5, 6) };
      const seventh = applyAttemptToTrack(track, 1, 7, true, 1, { 1: 8 });
      expect(seventh.unlockedLevel).toBe(1);
      const eighth = applyAttemptToTrack(seventh, 1, 8, false, 3, { 1: 8 });
      expect(eighth.exhausted).toEqual(['1_8']);
      expect(eighth.unlockedLevel).toBe(2);
    });

    it('never lets question 7 of a level stand in for question 1 of the next', () => {
      const track: LocalTrack = { ...empty, unlockedLevel: 2, completed: l1(1, 2, 3, 4, 5, 6, 7) };
      const next = applyAttemptToTrack(track, 1, 7, true, 1, { 1: 7 });
      expect(next.completed).toContain('1_7');
      expect(next.completed).not.toContain('2_1');
      expect(next.unlockedLevel).toBe(2);
    });

    it('ignores a finished slot beyond N (a custom question since removed)', () => {
      const track: LocalTrack = { ...empty, completed: [...l1(1, 2, 3, 4, 5), '1_7'] };
      const next = applyAttemptToTrack(track, 1, 5, true, 1, { 1: 6 });
      expect(next.unlockedLevel).toBe(1);
    });

    it('walks up through several sized levels', () => {
      const track: LocalTrack = {
        ...empty,
        completed: [...l1(1, 2, 3, 4, 5, 6, 7), '2_1', '2_2', '2_3', '2_4', '2_5'],
      };
      const next = applyAttemptToTrack(track, 2, 6, true, 1, { 1: 7 });
      expect(next.unlockedLevel).toBe(3);
    });
  });
});

describe('slot markers', () => {
  it('round-trips a slot and rejects anything else', () => {
    expect(slotMarker(3, 10)).toBe('3_10');
    expect(parseSlotMarker('3_10')).toEqual({ level: 3, activityNum: 10 });
    expect(parseSlotMarker('16')).toBeNull();
    expect(parseSlotMarker('a_b')).toBeNull();
    expect(parseSlotMarker('1_2_3')).toBeNull();
  });

  it('lists one level’s activity numbers', () => {
    expect(activitiesInLevel(['1_7', '2_1', '1_2', '1_2', 'junk'], 1)).toEqual([2, 7]);
    expect(activitiesInLevel(['1_7', '2_1'], 2)).toEqual([1]);
  });

  it('accepts only marker-shaped cached tracks', () => {
    expect(isLocalTrack(empty)).toBe(true);
    expect(isLocalTrack({ ...empty, completed: ['1_1'] })).toBe(true);
    // A track cached by a build that used numeric ids.
    expect(isLocalTrack({ ...empty, completed: [1, 2] })).toBe(false);
    expect(isLocalTrack(null)).toBe(false);
  });
});

describe('nextAttemptSeq', () => {
  const slot = { category: 'math', activityType: 'quiz', level: 1, activityNum: 2 };

  it('is 1 when there are no rows', () => {
    expect(nextAttemptSeq([], slot)).toBe(1);
  });

  it('counts matching rows, including pending ones, plus one', () => {
    const rows = [slot, { ...slot, pending: true }];
    expect(nextAttemptSeq(rows, slot)).toBe(3);
  });

  it('ignores rows for other slots', () => {
    const rows = [
      { ...slot, activityNum: 3 },
      { ...slot, level: 2 },
      { ...slot, activityType: 'jigsaw' },
      { ...slot, category: 'science' },
      slot,
    ];
    expect(nextAttemptSeq(rows, slot)).toBe(2);
  });
});
