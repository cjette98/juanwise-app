import { describe, expect, it } from 'vitest';
import { isSameAnswer, mergedAnswer, removeFlag, sameFlags, setFlag, toggleSameAnswer } from './same-answer';

/** Answer Choices: one "same answer in English and Tagalog" box per answer row. */

describe('isSameAnswer', () => {
  it('is ticked when both languages hold the same text', () => {
    expect(isSameAnswer('Rizal', 'Rizal')).toBe(true);
    expect(isSameAnswer(' Rizal ', 'Rizal')).toBe(true);
  });

  it('is clear for empty rows and real translations', () => {
    expect(isSameAnswer('', '')).toBe(false);
    expect(isSameAnswer('  ', ' ')).toBe(false);
    expect(isSameAnswer('Dog', 'Aso')).toBe(false);
    expect(isSameAnswer('Rizal', '')).toBe(false);
    expect(isSameAnswer('rizal', 'Rizal')).toBe(false);
  });
});

describe('sameFlags', () => {
  it('flags each paired row', () => {
    expect(sameFlags(['Rizal', 'Dog', '', ''], ['Rizal', 'Aso', '', ''])).toEqual([true, false, false, false]);
  });

  it('treats missing rows as empty', () => {
    expect(sameFlags(['A'], ['A', 'B'])).toEqual([true, false]);
    expect(sameFlags([], [])).toEqual([]);
  });
});

describe('mergedAnswer / toggleSameAnswer', () => {
  it('keeps English when it has text, else Tagalog', () => {
    expect(mergedAnswer('Dog', 'Aso')).toBe('Dog');
    expect(mergedAnswer('', 'Aso')).toBe('Aso');
    expect(mergedAnswer('  ', 'Aso')).toBe('Aso');
    expect(mergedAnswer('', '')).toBe('');
  });

  it('ticking copies one value into both languages', () => {
    expect(toggleSameAnswer(true, 'Dog', 'Aso')).toEqual({ en: 'Dog', tl: 'Dog' });
    expect(toggleSameAnswer(true, '', 'Luzon')).toEqual({ en: 'Luzon', tl: 'Luzon' });
  });

  it('clearing keeps the same text in both fields', () => {
    expect(toggleSameAnswer(false, 'Luzon', 'Luzon')).toEqual({ en: 'Luzon', tl: 'Luzon' });
  });
});

describe('setFlag / removeFlag', () => {
  it('keeps flags paired with their rows', () => {
    expect(setFlag([false, false, true], 1, true)).toEqual([false, true, true]);
    expect(removeFlag([true, false, true], 1)).toEqual([true, true]);
  });
});
