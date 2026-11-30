// ─── Leaving an activity (Adjustment 3, item 2) ──────────────────────────────
// Leaving before answering must not count as a failed attempt; only an attempt
// the player started answering counts (client, 2026-11-07). A player who
// leaves early comes back to a fresh timer. The on-screen Back button, Android's
// hardware back and the iOS swipe-back all go through this one rule.
//
// Pure on purpose (no React, no Expo), so it can be unit-tested.

import type { ApiQuestionType } from '@/shared/api/types';

export type ExitDecision = 'leave' | 'record-fail';

export function decideExit({ inPlay, started }: { inPlay: boolean; started: boolean }): ExitDecision {
  return inPlay && started ? 'record-fail' : 'leave';
}

/**
 * Whether the player has started answering a quiz question. Typed answers count
 * from the first character. A multiple-choice question counts once a choice is
 * picked: with Answer Mode a tap no longer submits, it opens the 10-second
 * confirm window, and walking out of that window is walking out of a started
 * answer. `answerPending` is that open window, for every question type.
 */
export function quizAnswerStarted(
  type: ApiQuestionType,
  textAnswer: string,
  enumAnswers: string[],
  answerPending = false,
): boolean {
  if (answerPending) return true;
  if (type === 'identification') return textAnswer.trim().length > 0;
  if (type === 'enumeration') return enumAnswers.some((a) => a.trim().length > 0);
  return false;
}
