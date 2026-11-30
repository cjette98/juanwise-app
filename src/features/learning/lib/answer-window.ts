// ─── Answer Mode: the confirm window ────────────────────────────────────────
// Client requirement: "Give players 10 seconds to change or confirm their final
// answer." Choosing an answer no longer submits it; it opens a 10-second
// window in which the player can change it or confirm it. Confirming, or the
// window running out, submits whatever is chosen at that moment.
//
//   idle ──select──▶ pending ──confirm / tick to 0 / clock──▶ confirmed
//                     │  ▲
//                     └──┘ select (moves the choice, keeps the countdown)
//
// `confirmed` is terminal until `reset`: the screen submits on the one
// pending → confirmed edge, so a double tap, the window running out and the
// activity clock expiring in the same moment can never submit twice — the
// protection the tap-to-grade change (evaluation items 3.1 and 4.1) gave.
//
// The countdown is counted in ticks, not wall-clock time, on purpose: the 60 s
// activity clock is tick-based too, so both stop together whenever ticks stop
// (a pop-up, the app in the background) and neither can run out behind the
// other's back.
//
// Pure on purpose (no React, no Expo), so it can be unit-tested.

export const ANSWER_WINDOW_SECONDS = 10;

/** What ended the window: the Confirm button, the 10 s running out, or the 60 s activity clock. */
export type ConfirmReason = 'button' | 'window' | 'clock';

export type AnswerWindow =
  | { status: 'idle' }
  | { status: 'pending'; selection: string; secondsLeft: number }
  | { status: 'confirmed'; selection: string; reason: ConfirmReason };

export const IDLE_WINDOW: AnswerWindow = { status: 'idle' };

/**
 * Choosing (or re-choosing) an answer. The first choice opens the window;
 * a later one only moves the choice — the countdown is not restarted, or a
 * player could hold the question open forever by tapping around.
 */
export function selectAnswer(w: AnswerWindow, selection: string): AnswerWindow {
  if (w.status === 'idle') return { status: 'pending', selection, secondsLeft: ANSWER_WINDOW_SECONDS };
  if (w.status === 'pending') return w.selection === selection ? w : { ...w, selection };
  return w;
}

/** One second of the window passing. Reaching 0 confirms what is chosen. */
export function tickWindow(w: AnswerWindow): AnswerWindow {
  if (w.status !== 'pending') return w;
  const secondsLeft = w.secondsLeft - 1;
  if (secondsLeft <= 0) return { status: 'confirmed', selection: w.selection, reason: 'window' };
  return { ...w, secondsLeft };
}

/** Confirm button, or the activity clock expiring while an answer is chosen. */
export function confirmAnswer(w: AnswerWindow, reason: ConfirmReason = 'button'): AnswerWindow {
  if (w.status !== 'pending') return w;
  return { status: 'confirmed', selection: w.selection, reason };
}

/** True exactly on the transition that must submit the answer. */
export function justConfirmed(prev: AnswerWindow, next: AnswerWindow): boolean {
  return prev.status === 'pending' && next.status === 'confirmed';
}

/** Whether an answer is chosen but not yet submitted. */
export function isPending(w: AnswerWindow): w is Extract<AnswerWindow, { status: 'pending' }> {
  return w.status === 'pending';
}
