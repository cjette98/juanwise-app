import { describe, expect, it } from 'vitest';
import {
  ANSWER_WINDOW_SECONDS,
  IDLE_WINDOW,
  confirmAnswer,
  isPending,
  justConfirmed,
  selectAnswer,
  tickWindow,
  type AnswerWindow,
} from './answer-window';

/** Answer Mode: 10 seconds to change or confirm an answer. */
describe('answer window', () => {
  it('opens a 10-second window on the first choice', () => {
    const w = selectAnswer(IDLE_WINDOW, 'Rizal');
    expect(ANSWER_WINDOW_SECONDS).toBe(10);
    expect(w).toEqual({ status: 'pending', selection: 'Rizal', secondsLeft: 10 });
    expect(isPending(w)).toBe(true);
    expect(isPending(IDLE_WINDOW)).toBe(false);
  });

  it('moves the choice without restarting the countdown', () => {
    let w = selectAnswer(IDLE_WINDOW, 'Rizal');
    w = tickWindow(tickWindow(tickWindow(w)));
    w = selectAnswer(w, 'Bonifacio');
    expect(w).toEqual({ status: 'pending', selection: 'Bonifacio', secondsLeft: 7 });
  });

  it('keeps the same object when the same choice is tapped again', () => {
    const w = selectAnswer(IDLE_WINDOW, 'Rizal');
    expect(selectAnswer(w, 'Rizal')).toBe(w);
  });

  it('confirms whatever is chosen when the countdown reaches 0', () => {
    let w: AnswerWindow = selectAnswer(IDLE_WINDOW, 'Rizal');
    for (let i = 0; i < ANSWER_WINDOW_SECONDS - 1; i++) w = tickWindow(w);
    expect(w).toEqual({ status: 'pending', selection: 'Rizal', secondsLeft: 1 });
    w = selectAnswer(w, 'Mabini');
    const next = tickWindow(w);
    expect(next).toEqual({ status: 'confirmed', selection: 'Mabini', reason: 'window' });
    expect(justConfirmed(w, next)).toBe(true);
  });

  it('confirms on the button, or on the activity clock with its reason', () => {
    const w = selectAnswer(IDLE_WINDOW, 'Rizal');
    expect(confirmAnswer(w)).toEqual({ status: 'confirmed', selection: 'Rizal', reason: 'button' });
    expect(confirmAnswer(w, 'clock')).toEqual({ status: 'confirmed', selection: 'Rizal', reason: 'clock' });
  });

  it('submits once: a confirmed window ignores further confirms, ticks and choices', () => {
    const pending = selectAnswer(IDLE_WINDOW, 'Rizal');
    const done = confirmAnswer(pending);
    expect(justConfirmed(pending, done)).toBe(true);
    for (const next of [confirmAnswer(done), confirmAnswer(done, 'clock'), tickWindow(done), selectAnswer(done, 'Mabini')]) {
      expect(next).toBe(done);
      expect(justConfirmed(done, next)).toBe(false);
    }
  });

  it('does nothing while idle: no tick, nothing to confirm', () => {
    expect(tickWindow(IDLE_WINDOW)).toBe(IDLE_WINDOW);
    expect(confirmAnswer(IDLE_WINDOW)).toBe(IDLE_WINDOW);
    expect(confirmAnswer(IDLE_WINDOW, 'clock')).toBe(IDLE_WINDOW);
  });
});
