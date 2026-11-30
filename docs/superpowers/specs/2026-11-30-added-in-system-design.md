# "Added in System" — design

Source: client doc `ADDED IN SYSTEM.docx` (2026-11-21), headed "Mobile application
admin (teacher & main admin — website)". Four items. Decisions below were made
with the user on 2026-11-30.

| # | Item | Repos | Size |
|---|------|-------|------|
| 1 | Answer Mode — 10 s to change or confirm | app | S–M |
| 2 | Custom quiz questions beyond 6, per level | be, admin, app | L |
| 3 | 24-piece puzzle (4 rows × 6 cols) | be, admin, app | S |
| 4 | "Same answer in English and Tagalog" checkbox | admin, app (be: none) | M |

Build order: 3 → 4 → 1 → 2 (smallest and least risky first; 4 also fixes a
live web-admin bug, see below).

---

## 1. Answer Mode

**Always on** (not a pack setting), **all question types**. App only.

- **Multiple choice:** tapping a choice *selects* it (highlighted, no
  right/wrong shown, no sound). A 10-second confirm bar appears with a
  countdown and a **Confirm** button. Tapping another choice moves the
  selection; it does **not** restart the 10 s. Confirm, or the bar reaching 0,
  submits the selected choice — grading, sound and the result call happen then,
  exactly as a tap does today.
- **Identification / enumeration:** pressing Submit opens the same 10 s window.
  The inputs stay editable; Confirm or 0 s submits what is in them at that
  moment. Submit's existing "all fields filled" rule still gates opening the
  window.
- **Clock keeps running** during the window. `timeUsed` is read at confirm.
  If the 60 s activity clock hits 0 while a window is open, the current
  selection is submitted as an answer (`timeUsed = 60`, `timedOut = false`) —
  the player chose something in time and shouldn't get a timeout fail for it.
  With no selection, expiry behaves as today (timed-out fail).
- **Leaving** during the window counts as a started answer (failed try), so
  `quizAnswerStarted` in `exit-rule.ts` returns true for multiple choice once a
  choice is selected.
- No BE change: the payload and scoring are unchanged.

## 2. Custom quiz questions (per level, quiz only)

**Model.** A level's quiz size is `6 + extras`, extras numbered 7…10 with no
gaps (max **10** per level). No count field is stored: the size of
`(pack, category, level)` is 6 plus the number of stored question docs with
`activityNum > 6`. Jigsaw stays at exactly 6 everywhere.

**Authoring (web admin + mobile admin).** The activity list for a level shows
1…N plus an **Add question** button (hidden at 10). It opens the editor for
`N + 1`; nothing exists until it is saved (extras have no default content, so
they are always authored). Only the **last** extra (N > 6) shows **Remove**.
Questions 1–6 keep today's "revert to default" behaviour.

**Removing.** Blocked once any student has a result on that question: the BE
looks up classes using the pack and refuses with 409 "Students have already
answered this question" if a matching quiz result exists. Editing is always
allowed.

**Counts fully.** Extras behave like any other activity:
- Unlock: a level opens the next once all **N** of its quiz activities are
  completed or exhausted (BE `progress-rules.ts` and the app's mirror).
- Points: 15 per activity, so a level's max is `15 × N`; medals/thresholds that
  are "out of 90" or "/6" become out of `15 × N` / `N`.
- Totals, trophy tiers and completion % use the student's own pack maximum.
- Leaderboard ranks **raw points** (more questions → more possible points).
- Adding a question after a student finished the level does not re-lock the
  next level (unlocks never regress — existing rule).

**BE changes.**
- `QUIZ_MAX_ACTIVITIES_PER_LEVEL = 10`; quiz `activityNum` validators (content
  params, results, progress) accept 1–10; jigsaw paths keep 1–6.
- `PUT` question with `activityNum > 6` only allowed for `N + 1` (no gaps) or
  an existing extra.
- `DELETE` question with `activityNum > 6`: only the last one, and the
  results check above.
- `listQuestions` returns 1…N (overrides beyond 6 included).
- A helper `quizLevelSizes(packId)` → `{ "category_level": N }` used by
  progress unlock and by scoring summaries (`totalActivities`, maxima,
  `levelsCompleted`) for the student's class pack.
- Browser player (`web/webapp.ts`) loops to N.

**App changes.**
- Level size from the class's question list (count per category/level, quiz).
- Replace the global-id encoding `(level − 1) × 6 + n` in
  `game-progress-context.tsx` / `attempt-rules.ts` with `level_activityNum`
  keys (as the BE already uses) — otherwise activity 7 collides with the next
  level's activity 1.
- Every hard-coded `[1..6]`, `/ 6`, `90`, "of 6" in the quiz list, level map,
  level summary, student summary, totals and i18n strings takes N. Game-limit
  maxima become functions of the pack's sizes.
- Mobile admin content manager: Add / Remove as above.

## 3. 24-piece puzzle

Add 24 to the allowed cuts everywhere: BE `JIGSAW_PIECE_COUNTS`, app and admin
`ApiJigsawPieceCount`, pickers (`PIECE_CHOICES`, `PIECE_COUNTS` — label
"24 pieces · Expert"), and the grid maps (`gridFor`, `getGrid`, admin preview)
with `24 → { rows: 4, cols: 6 }`. The board stays square, so pieces are taller
than wide; the tray already scrolls. Not part of the default ramp — teachers
pick it explicitly. Also fix `level-summary-screen.tsx`, which shows the
default ramp instead of the teacher's chosen cut.

## 4. "Same answer in English and Tagalog"

**Storage: none new.** The box is a UI shortcut: checked writes one value into
both `choices[i]` and `en.choices[i]` (likewise `correctAnswer` /
`en.correctAnswer`). On load a row is checked when both languages hold the
same non-empty text. New empty rows start unchecked.

- Checked → one full-width input; unchecked → EN and TL side by side
  (as in the client's screenshot). Unchecking keeps the shared text in both
  fields so the teacher can then edit one.
- Correct answer must still match a choice in each language; existing per-
  language validation reports which language is off.
- Identification answer + alternatives get the same box; enumeration pool
  items too.

**Mobile admin** (`question-editor-screen.tsx`): add the box under each choice
and under the correct answer; small local `Checkbox` component modelled on
`terms-screen.tsx`.

**Web admin** (`quiz-screen.tsx`, `quiz-draft.ts`): **live bug** — the editor is
Tagalog-only, but the BE has required `en` on every question save since
`60c4aa3` (confirmed on production `docs.json`), so web saves are currently
rejected. Add English fields (question, hint, explanation, mini-lesson,
choices, correct answer, identification alternatives, enumeration pool) to the
draft, types and request, then the checkbox, reusing the `.check` CSS.

## Testing

Unit tests alongside each change (vitest in all three repos): jigsaw grid/
picker, editor draft ↔ request mapping with the same-answer box, answer-mode
state machine (select / change / confirm / auto-confirm / clock expiry / exit),
BE validators and delete guard, progress unlock with N ≠ 6, scoring maxima,
app progress keys. Manual run of the app for answer mode and a 24-piece
puzzle.

## Delivery

One branch + PR per repo per item, merged in build order. BE and admin need a
manual `vercel --prod` (ask before deploying). The BE for items 2 and 3 must be
deployed before the app/admin changes that depend on it are released.
