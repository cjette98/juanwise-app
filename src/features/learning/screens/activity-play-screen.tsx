import React, { useEffect, useMemo, useRef, useState } from 'react';
import { decideExit, quizAnswerStarted } from '@/features/learning/lib/exit-rule';
import { useExitGuard } from '@/features/learning/lib/use-exit-guard';
import { View, StyleSheet, TouchableOpacity, Modal, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { TextInput } from '@/shared/components/ui/capped-text';
import { useGameProgress } from '@/features/learning/context/game-progress-context';
import { useClassContent, useLevelSize } from '@/features/learning/context/class-content-context';
import ActivityTimer, { ActivityTimerHandle, ActivityTimerResult } from '@/shared/components/activity-timer';
import { isPass, levelScore, starsForMedal, useStudentResults } from '@/features/results/context/student-results-context';
import { useUser } from '@/features/auth/context/user-context';
import { ApiError, errorMessage } from '@/shared/api';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { toNum } from '@/shared/lib/params';
import { matchesIdentificationAnswer } from '@/features/learning/lib/answer-matching';
import { Screen, ScreenHeader, Card, Button, Icon, ScoreBadge, StarRow, ZoomableImage, H1, H2, Body, BodyStrong, Label, Caption } from '@/shared/components/ui';
import { tokens, categoryColor } from '@/shared/theme/tokens';
import { typeScale } from '@/shared/theme/typography';
import { scorePass, triesLeft } from '@/features/learning/lib/attempt-rules';
import { useLanguage, type TranslationKey } from '@/shared/i18n/language-context';
import { difficultyLabelKey } from '@/features/learning/lib/activity-list-model';
import { useSound } from '@/shared/audio/sound-context';
import { getCategoryMeta } from '@/shared/content/category-meta';
import {
  IDLE_WINDOW,
  confirmAnswer,
  isPending,
  justConfirmed,
  selectAnswer,
  tickWindow,
  type AnswerWindow,
} from '@/features/learning/lib/answer-window';
import { AnswerConfirmBar } from '@/features/learning/components/answer-confirm-bar';

function shuffleChoices(choices: string[]) {
  const arr = [...choices];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatTime(seconds?: number | null) {
  const s = Math.max(0, Math.round(seconds ?? 0));
  return `00:${String(s).padStart(2, '0')}`;
}

const QUESTION_TYPE_KEYS: Record<string, TranslationKey> = {
  'multiple-choice': 'typeMultipleChoice',
  identification: 'typeIdentification',
  enumeration: 'typeEnumeration',
};

const CHOICE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

type Phase = 'hint' | 'question' | 'success' | 'incorrect';

export default function ActivityPlayScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    category: string;
    label: string;
    color: string;
    activityType: string;
    level: string;
    activityNum: string;
    difficulty: string;
  }>();
  const { category, color, activityType, difficulty } = params;
  const level = toNum(params.level, 1);
  const activityNum = toNum(params.activityNum, 1);
  const { t } = useLanguage();
  const label = t(getCategoryMeta(category).labelKey) || params.label;
  const questionTypeLabel = (type: string) => (QUESTION_TYPE_KEYS[type] ? t(QUESTION_TYPE_KEYS[type]) : type);
  const { recordOutcome, refresh: refreshProgress } = useGameProgress();
  const { addResult, results } = useStudentResults();
  const { name: studentName, uid } = useUser();
  // 6, or the level's N with the teacher's custom questions.
  const levelSizeNow = useLevelSize(category, 'quiz', level);
  // The level's running score, shown on every result pop-up (Adjustment 3, item 5).
  const levelNow = useMemo(
    () => levelScore(results, { uid, category, activityType: 'quiz', level }, levelSizeNow),
    [results, uid, category, level, levelSizeNow],
  );
  // Content and the app-wide "Mini-Lesson" toggle both come from the content
  // module now, so an admin's edit reaches every student's device.
  const { showMiniLesson, ready: adminReady, getEffectiveQuestion } = useClassContent();

  const headerColor = color || tokens.color.primary;
  const cat = categoryColor(category);

  const q = useMemo(
    () => getEffectiveQuestion(category, level, activityNum),
    [getEffectiveQuestion, category, level, activityNum],
  );
  // `getEffectiveQuestion` builds a fresh object each call, so identity is not a
  // usable dependency — key the reset effects on the content itself instead.
  // The answers are part of the signature too: an admin can edit only the
  // accepted spellings of an identification question, and the typed answer must
  // still be cleared when that lands.
  const questionSignature = [
    q.type,
    q.question,
    (q.choices ?? []).join('~'),
    q.requiredAnswers ?? '',
    q.correctAnswer,
    (q.acceptedAnswers ?? []).join('~'),
    (q.answerPool ?? []).join('~'),
  ].join('|');

  // Number of input "tabs" to show for Enumeration — the Admin's required
  // count (falls back to the pool size, or 1, if somehow unset).
  const requiredAnswers = q.type === 'enumeration' ? Math.max(1, q.requiredAnswers || q.answerPool?.length || 1) : 0;

  const { playSfx } = useSound();
  const [phase, setPhase] = useState<Phase>('hint');
  const [choices, setChoices] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState('');
  const [enumAnswers, setEnumAnswers] = useState<string[]>([]);
  const [result, setResult] = useState<(ActivityTimerResult & { stars: number; points: number }) | null>(null);
  const [enumCorrectCount, setEnumCorrectCount] = useState(0);
  const [queued, setQueued] = useState(false);
  const [attemptSeq, setAttemptSeq] = useState(0);
  // After a fail: how many tries remain, or that the activity is now closed.
  const triesLine = (seq: number) => {
    const left = triesLeft(seq);
    return left > 0
      ? t('triesLeftAfterFail', { n: left, tries: t(left === 1 ? 'tryWordOne' : 'tryWordMany') })
      : t('activityFinishedNoTries');
  };
  const [submitting, setSubmitting] = useState(false);
  /**
   * The answer the student just gave and whether it was right, set on the tap
   * itself rather than when the server replies (evaluation items 3.1 and 4.1).
   * Waiting for the round trip left the screen looking dead, so students tapped
   * again; the grading is local anyway — the server only decides the points.
   */
  const [picked, setPicked] = useState<{ value: string; correct: boolean } | null>(null);
  /**
   * Answer Mode: a choice (or a Submit on a typed answer) opens a 10-second
   * window to change or confirm it; `picked` above is only set once it is
   * confirmed. The ref is the source of truth so two confirms landing in the
   * same frame (a double tap, the window and the clock running out together)
   * see each other and submit once; the state copy is what renders.
   */
  const [answerWindow, setAnswerWindow] = useState<AnswerWindow>(IDLE_WINDOW);
  const answerWindowRef = useRef<AnswerWindow>(IDLE_WINDOW);
  const [ranOutOfTime, setRanOutOfTime] = useState(false);
  /** Set when the server has no try left, so the way out is never guarded again. */
  const [closed, setClosed] = useState(false);
  const [attemptKey] = useState(0);

  const timerRef = useRef<ActivityTimerHandle>(null);

  // The question can arrive (or change) after the first render, once the
  // content fetch lands — re-shuffle the choices and re-size the enumeration
  // boxes when it does.
  useEffect(() => {
    setChoices(q.choices ? shuffleChoices(q.choices) : []);
    setEnumAnswers(Array(requiredAnswers).fill(''));
    setTextAnswer('');
    setPicked(null);
    answerWindowRef.current = IDLE_WINDOW;
    setAnswerWindow(IDLE_WINDOW);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionSignature, requiredAnswers]);

  // Once the admin setting has loaded, skip straight to the question if
  // Mini-Lesson is turned off — but only while we're still sitting on the
  // 'hint' phase (don't yank the player out of question/success/incorrect).
  useEffect(() => {
    if (adminReady && !showMiniLesson) {
      setPhase((p) => (p === 'hint' ? 'question' : p));
    }
  }, [adminReady, showMiniLesson]);

  // Identification accepts the alternative spellings the admin listed; every
  // other type keeps the single case-insensitive comparison it always had.
  const isCorrect = (given: string) =>
    q.type === 'identification'
      ? matchesIdentificationAnswer(given, q.correctAnswer, q.acceptedAnswers)
      : given.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();

  // Enumeration: every tab must be filled, must match a distinct entry in
  // the Admin's answer pool (case-insensitive), and no repeats across tabs.
  // Returns how many of the given answers were valid pool matches (used
  // both to decide pass/fail and to show "X / Y correct" in the popups).
  const checkEnumerationAnswers = (given: string[]) => {
    const pool = new Set((q.answerPool || []).map((a) => a.trim().toLowerCase()));
    const seen = new Set<string>();
    let correctCount = 0;
    for (const raw of given) {
      const norm = raw.trim().toLowerCase();
      if (!norm) continue;
      if (pool.has(norm) && !seen.has(norm)) {
        seen.add(norm);
        correctCount++;
      }
    }
    const allFilled = given.every((a) => a.trim().length > 0);
    const passed = allFilled && correctCount === requiredAnswers;
    return { correctCount, passed };
  };

  const handleStartQuestion = () => {
    playSfx('tap');
    setPhase('question');
  };

  /**
   * One shot per attempt. What the screen reports is only what it observed —
   * how many required answers were right, the time used, whether the clock ran
   * out. The API turns that into points and a medal and advances progress in
   * the same call, then this shows back what the server actually awarded.
   */
  const recordAttempt = async (
    timerResult: ActivityTimerResult,
    passed: boolean,
    timedOut: boolean,
    correctCount?: number,
  ) => {
    if (typeof correctCount === 'number') setEnumCorrectCount(correctCount);
    setRanOutOfTime(timedOut);

    const requiredCount = q.type === 'enumeration' ? requiredAnswers : 1;
    const observedCorrect =
      q.type === 'enumeration' ? (correctCount ?? 0) : passed ? 1 : 0;

    setSubmitting(true);
    try {
      const { result: recorded, queued: wasQueued } = await addResult({
        category,
        activityType: 'quiz',
        level,
        activityNum,
        timeUsed: timerResult.timeUsed,
        timedOut,
        correctCount: observedCorrect,
        requiredCount,
      });

      setQueued(wasQueued);
      setAttemptSeq(recorded.attemptSeq);
      setResult({
        ...timerResult,
        medal: recorded.medal,
        points: recorded.points,
        stars: starsForMedal(recorded.medal),
      });

      // A pass can be worth 0 points and no medal after failed tries (F4).
      if (isPass(recorded)) {
        recordOutcome(category, activityType, level, activityNum, true, recorded.attemptSeq, { queued: wasQueued });
        setPhase('success');
      } else {
        recordOutcome(category, activityType, level, activityNum, false, recorded.attemptSeq, { queued: wasQueued });
        setPhase('incorrect');
      }
    } catch (err) {
      // Only a payload the server refuses outright lands here — an outage is
      // queued by addResult instead. Let the student retry rather than
      // silently losing the attempt.
      if (err instanceof ApiError && err.status === 409) {
        // The server has no try left for this activity (cap reached or already
        // passed). Retrying here can never succeed, so sync the cards and leave.
        void refreshProgress();
        setClosed(true);
        Alert.alert(t('notRecordedTitle'), errorMessage(err, t('notRecordedAnswerMsg')), [
          { text: t('okBtn'), onPress: () => router.back() },
        ], { cancelable: false });
        return;
      }
      Alert.alert(t('notRecordedTitle'), errorMessage(err, t('notRecordedAnswerMsg')));
      setPicked(null);
      closeWindow();
      setPhase('question');
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * Submits the confirmed answer: grading, sound, timer stop and the result
   * call happen here exactly as they used to on the tap. Typed answers are read
   * as they are now, not as they were when Submit opened the window — the
   * boxes stay editable for those 10 seconds.
   *
   * `clockResult` is the 60 s clock's own reading when it ran out with an
   * answer chosen: that answer still counts as given, at the full 60 s.
   */
  const submitAnswer = (selection: string, clockResult?: ActivityTimerResult) => {
    const timerResult = clockResult ?? timerRef.current?.stop();
    if (!timerResult) return;
    const answeredInTime = { ...timerResult, timedOut: false };
    if (q.type === 'enumeration') {
      const { correctCount, passed } = checkEnumerationAnswers(enumAnswers);
      // Mark and sound the answer on this frame; the pop-up follows when the
      // server has scored it.
      setPicked({ value: enumAnswers.join('|'), correct: passed });
      playSfx(passed ? 'correct' : 'wrong');
      void recordAttempt(answeredInTime, passed, false, correctCount);
      return;
    }
    const given = q.type === 'identification' ? textAnswer : selection;
    const correct = isCorrect(given);
    setPicked({ value: given, correct });
    playSfx(correct ? 'correct' : 'wrong');
    void recordAttempt(answeredInTime, correct, false);
  };

  /** Every window change goes through here; the pending → confirmed edge submits, once. */
  const moveWindow = (next: AnswerWindow, clockResult?: ActivityTimerResult) => {
    const prev = answerWindowRef.current;
    if (next === prev) return;
    answerWindowRef.current = next;
    setAnswerWindow(next);
    if (justConfirmed(prev, next) && next.status === 'confirmed') submitAnswer(next.selection, clockResult);
  };

  /** Drops an open window without submitting it (walked out, or the save failed). */
  function closeWindow() {
    answerWindowRef.current = IDLE_WINDOW;
    setAnswerWindow(IDLE_WINDOW);
  }

  // The countdown's timeout outlives the render that set it, and a typed answer
  // can change in that second — so it calls the latest `moveWindow`, which
  // reads the latest inputs.
  const moveWindowRef = useRef(moveWindow);
  useEffect(() => {
    moveWindowRef.current = moveWindow;
  });

  // Choosing a multiple-choice answer only selects it (no colour, no sound);
  // a typed answer's Submit does the same. Neither submits until confirmed.
  const handleSelect = (selection: string) => {
    if (phase !== 'question' || submitting || picked) return;
    moveWindow(selectAnswer(answerWindowRef.current, selection));
  };

  const handleConfirm = () => {
    if (phase !== 'question' || submitting) return;
    moveWindow(confirmAnswer(answerWindowRef.current, 'button'));
  };

  // One second per tick, and only while the question is up — the same rule
  // as the 60 s clock, which is paused in every other phase. Keyed on the
  // seconds left, not the selection, so changing the answer does not restart
  // the second already under way.
  const windowSecondsLeft = isPending(answerWindow) ? answerWindow.secondsLeft : null;
  useEffect(() => {
    if (windowSecondsLeft === null || phase !== 'question') return;
    const id = setTimeout(() => moveWindowRef.current(tickWindow(answerWindowRef.current)), 1000);
    return () => clearTimeout(id);
  }, [windowSecondsLeft, phase]);

  const updateEnumAnswer = (index: number, value: string) => {
    setEnumAnswers((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const handleExpire = (timerResult: ActivityTimerResult) => {
    if (phase === 'success' || phase === 'incorrect') return;
    // An answer waiting in the confirm window was given in time; submit it
    // rather than calling the attempt a time-out.
    if (isPending(answerWindowRef.current)) {
      moveWindow(confirmAnswer(answerWindowRef.current, 'clock'), timerResult);
      return;
    }
    playSfx('wrong');
    const correctCount =
      q.type === 'enumeration' ? checkEnumerationAnswers(enumAnswers).correctCount : undefined;
    void recordAttempt(timerResult, false, true, correctCount);
  };

  // Every way out while the question is up (Back button, Android back, iOS
  // swipe) lands here. Leaving before starting an answer records nothing and
  // the next visit starts a fresh timer; leaving a started answer counts as a
  // failed attempt, as before (Adjustment 3, item 2). An answer waiting in the
  // confirm window is a started one, whatever the question type.
  const answerStarted = quizAnswerStarted(q.type, textAnswer, enumAnswers, isPending(answerWindow));
  const exitCorrectCount = q.type === 'enumeration' ? checkEnumerationAnswers(enumAnswers).correctCount : undefined;
  useExitGuard(phase === 'question' && !closed, () => {
    if (submitting) return 'stay';
    if (decideExit({ inPlay: true, started: answerStarted }) === 'leave') {
      timerRef.current?.stop();
      return 'leave';
    }
    // The chosen answer is not submitted: walking out is a failed try.
    closeWindow();
    const timerResult = timerRef.current?.stop();
    if (timerResult) void recordAttempt(timerResult, false, false, exitCorrectCount);
    return 'stay';
  });

  const handleBackPress = () => {
    router.back();
  };

  const handleContinue = () => {
    router.back();
  };

  const filledCount = enumAnswers.filter((a) => a.trim()).length;
  const answerPending = isPending(answerWindow);
  /**
   * "Activity Complete (Incorrect)" was the title whether the clock ran out,
   * the answer was wrong or the student walked out. The client asked that a
   * wrong answer say so (item 4.3); the rest of the pop-up is the one it has
   * always shown, which is what they asked to keep.
   */
  const incorrectTitle = ranOutOfTime
    ? t('timeUpTitle')
    : picked
      ? t('answerIncorrectTitle')
      : t('activityCompleteIncorrect');
  const answerBoxTint = picked
    ? { borderColor: picked.correct ? tokens.color.success : tokens.color.danger }
    : null;

  // A retry pass already carries the failed tries' deduction; spell it out
  // against what the time alone earned (Correction 3, #1).
  const timePoints = result ? scorePass(result.timeUsed, 1).points : 0;
  const retryCut = result ? timePoints - result.points : 0;

  return (
    <Screen>
      <ScreenHeader
        title={t('headerLevelTitle', { label, level })}
        subtitle={t('quizPlaySubtitle', {
          type: questionTypeLabel(q.type),
          difficulty: t(difficultyLabelKey(difficulty)),
          num: activityNum,
        })}
        color={headerColor}
        right={
          <ActivityTimer
            key={attemptKey}
            ref={timerRef}
            durationSeconds={60}
            color={color}
            isPaused={phase === 'hint' || phase === 'success' || phase === 'incorrect'}
            onExpire={handleExpire}
          />
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {!adminReady && (
          <Card style={styles.hintCard}>
            <ActivityIndicator color={headerColor} />
            <Body style={styles.loadingText}>{t('fetchingQuestion')}</Body>
          </Card>
        )}

        {adminReady && phase === 'hint' && (
          <Card style={styles.hintCard}>
            <View style={[styles.hintChip, { backgroundColor: tokens.color.goldSoft }]}>
              <Icon name="lightbulb" size={26} color={tokens.color.goldDark} />
            </View>
            <Label style={styles.hintLabel}>{t('miniLessonHeading')}</Label>
            {/* The picture an admin uploaded for this exact mini-lesson. Only a
                quiz question can carry one, and only when somebody illustrated
                it — an unillustrated question keeps the text-only card it had. */}
            {!!q.miniLessonImageUrl && (
              <ZoomableImage
                source={{ uri: q.miniLessonImageUrl }}
                style={styles.hintImage}
                containerStyle={styles.hintImageWrap}
                openLabel={t('openPictureLabel')}
                zoomHint={t('pictureZoomHint')}
                closeLabel={t('closePictureLabel')}
                zoomInLabel={t('zoomInLabel')}
                zoomOutLabel={t('zoomOutLabel')}
              />
            )}
            <Body style={styles.hintText}>{q.hint}</Body>
            <Button label={t('startQuestion')} onPress={handleStartQuestion} color={cat.base} shadowColor={cat.dark} style={styles.fullWidthButton} />
          </Card>
        )}

        {adminReady && phase === 'question' && (
          <Card style={styles.questionCard}>
            <H1 style={styles.questionText}>{q.question}</H1>

            {q.type === 'multiple-choice' && (
              <View style={styles.choicesWrap}>
                {choices.map((choice, i) => {
                  const isPicked = picked?.value === choice;
                  // Selected but not confirmed: filled in the category colour,
                  // which says "chosen" without giving away right or wrong.
                  const isSelected = !picked && answerWindow.status === 'pending' && answerWindow.selection === choice;
                  // Green or red the instant it is confirmed; the others fade
                  // so the marked one is unmistakable, and nothing stays tappable.
                  const tint: { line: string; fill: string; ink: string; chip?: string } | null = isPicked
                    ? picked.correct
                      ? { line: tokens.color.success, fill: tokens.color.successSoft, ink: tokens.color.successInk }
                      : { line: tokens.color.danger, fill: tokens.color.dangerSoft, ink: tokens.color.dangerInk }
                    : isSelected
                      ? { line: headerColor, fill: headerColor, ink: tokens.color.onDark, chip: tokens.color.onDarkChip }
                      : null;
                  return (
                    <TouchableOpacity
                      key={choice}
                      style={[
                        styles.choiceRow,
                        { borderColor: tint?.line ?? headerColor },
                        tint && { backgroundColor: tint.fill },
                        picked && !isPicked && styles.choiceRowFaded,
                      ]}
                      onPress={() => handleSelect(choice)}
                      disabled={!!picked || submitting}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !!picked, selected: isPicked || isSelected }}
                    >
                      <View style={[styles.choiceChip, { backgroundColor: tint?.chip ?? tint?.line ?? headerColor }]}>
                        {isPicked ? (
                          <Icon
                            name={picked.correct ? 'check' : 'close'}
                            size={18}
                            color={tokens.color.onDark}
                            strokeWidth={3}
                          />
                        ) : (
                          <BodyStrong style={styles.choiceChipText}>{CHOICE_LETTERS[i] ?? i + 1}</BodyStrong>
                        )}
                      </View>
                      <Body style={[styles.choiceText, { color: tint?.ink ?? headerColor }]}>{choice}</Body>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {q.type === 'identification' && (
              <View style={styles.identificationWrap}>
                <TextInput
                  style={[styles.textInput, answerBoxTint]}
                  value={textAnswer}
                  onChangeText={setTextAnswer}
                  editable={!picked && !submitting}
                  placeholder={t('typeYourAnswer')}
                  placeholderTextColor={tokens.color.inkFaint}
                />
                {!answerPending && (
                  <Button
                    label={t('submitBtn')}
                    onPress={() => handleSelect(textAnswer)}
                    disabled={!!picked || submitting}
                    color={cat.base}
                    shadowColor={cat.dark}
                    style={styles.fullWidthButton}
                  />
                )}
              </View>
            )}

            {q.type === 'enumeration' && (
              <View style={styles.identificationWrap}>
                <Caption style={styles.enumHelper}>
                  {t('enumHelper', { required: requiredAnswers, filled: filledCount })}
                </Caption>
                {enumAnswers.map((val, i) => (
                  <View key={i} style={styles.enumRow}>
                    <View style={[styles.enumIndexBadge, { backgroundColor: headerColor }]}>
                      <Label style={styles.enumIndexText}>{i + 1}</Label>
                    </View>
                    <TextInput
                      style={[styles.textInput, styles.enumInput, answerBoxTint]}
                      value={val}
                      onChangeText={(text) => updateEnumAnswer(i, text)}
                      editable={!picked && !submitting}
                      placeholder={t('answerNPlaceholder', { n: i + 1 })}
                      placeholderTextColor={tokens.color.inkFaint}
                    />
                  </View>
                ))}
                {!answerPending && (
                  <Button
                    label={t('submitCompleteAnswer')}
                    onPress={() => handleSelect(enumAnswers.join('|'))}
                    disabled={!!picked || submitting}
                    color={cat.base}
                    shadowColor={cat.dark}
                    style={styles.fullWidthButton}
                  />
                )}
              </View>
            )}
            {answerWindow.status === 'pending' && !picked && (
              <AnswerConfirmBar
                secondsLeft={answerWindow.secondsLeft}
                onConfirm={handleConfirm}
                disabled={submitting}
                color={cat.base}
                shadowColor={cat.dark}
              />
            )}
            {submitting && (
              <View style={styles.scoringRow}>
                <ActivityIndicator color={headerColor} />
                <Caption style={styles.scoringText}>{t('scoringAnswer')}</Caption>
              </View>
            )}
          </Card>
        )}
      </ScrollView>

      <TouchableOpacity style={styles.backButton} onPress={handleBackPress} activeOpacity={0.85}>
        <Icon name="chevronLeft" size={16} color={tokens.color.onDark} strokeWidth={3} />
        <BodyStrong style={styles.backButtonText}>{t('backA11y')}</BodyStrong>
      </TouchableOpacity>

      {/* Option A: PASSED */}
      <Modal visible={phase === 'success'} transparent animationType="fade">
        <View style={styles.modalRoot}>
          <View style={styles.modalBackdrop} />
          <Card style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetTitleRow}>
              <View style={[styles.sheetTitleIcon, { backgroundColor: tokens.color.successSoft }]}>
                <Icon name="check" size={22} color={tokens.color.success} strokeWidth={3} />
              </View>
              <H2 style={styles.successTitle}>{t('activityCompleteTitle')}</H2>
            </View>
            <ScoreBadge points={result?.points ?? 0} tone="win" label={t('pointsWord')} />
            {retryCut > 0 && (
              <Body style={styles.deductionLine}>{t('passNetLine', { points: timePoints, deducted: retryCut, net: result?.points ?? 0 })}</Body>
            )}
            <View style={styles.detailBlock}>
              <Body style={styles.detailLine}>{t('detailStudent', { name: studentName })}</Body>
              <View style={styles.detailRow}>
                <Icon name="clock" size={15} color={tokens.color.inkMuted} />
                <Body style={styles.detailLine}>{t('detailTime', { time: formatTime(result?.timeUsed) })}</Body>
              </View>
              <View style={styles.detailRow}>
                <Body style={styles.detailLine}>{t('starsEarnedLabel')}</Body>
                <StarRow earned={result?.stars ?? 0} />
              </View>
              {q.type === 'enumeration' && (
                <Body style={styles.detailLine}>{t('detailAnswersCorrect', { correct: enumCorrectCount, required: requiredAnswers })}</Body>
              )}
              <Body style={styles.detailLine}>{t('detailCategory', { label })}</Body>
              <Body style={styles.detailLine}>{t('detailActivityTypeQuiz', { type: questionTypeLabel(q.type) })}</Body>
              <Body style={styles.detailLine}>{t('detailQuestionCount', { num: activityNum, total: levelSizeNow, level })}</Body>
              <BodyStrong style={styles.detailLine}>{t('levelScoreLine', { points: levelNow.points, max: levelNow.maxPoints, done: levelNow.done, of: levelNow.of })}</BodyStrong>
              {queued && <Caption style={styles.queuedLine}>{t('offlineQueuedNote')}</Caption>}
            </View>
            <Button label={t('proceedNextActivity')} onPress={handleContinue} color={cat.base} shadowColor={cat.dark} style={styles.fullWidthButton} />
          </Card>
        </View>
      </Modal>

      {/* Option B: FAILED / RED FLAG */}
      <Modal visible={phase === 'incorrect'} transparent animationType="fade">
        <View style={styles.modalRoot}>
          <View style={styles.modalBackdrop} />
          <Card style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetTitleRow}>
              <View style={[styles.sheetTitleIcon, { backgroundColor: tokens.color.dangerSoft }]}>
                <Icon name="close" size={22} color={tokens.color.danger} strokeWidth={3} />
              </View>
              <H2 style={styles.timeUpTitle}>{incorrectTitle}</H2>
            </View>
            <ScoreBadge points={result?.points ?? 0} tone="loss" label={t('pointsWord')} />
            <View style={styles.detailBlock}>
              <Body style={styles.detailLine}>{t('detailStudent', { name: studentName })}</Body>
              <View style={styles.detailRow}>
                <Icon name="clock" size={15} color={tokens.color.inkMuted} />
                <Body style={styles.detailLine}>{t('detailTime', { time: formatTime(result?.timeUsed) })}</Body>
              </View>
              <View style={styles.detailRow}>
                <Icon name="flag" size={15} color={tokens.color.danger} />
                <BodyStrong style={styles.flagLine}>{t('statusFailedIncorrect')}</BodyStrong>
              </View>
              <Body style={styles.detailLine}>{triesLine(attemptSeq)}</Body>
              {q.type === 'enumeration' && (
                <Body style={styles.detailLine}>{t('detailAnswersCorrect', { correct: enumCorrectCount, required: requiredAnswers })}</Body>
              )}
              <Body style={styles.detailLine}>{t('detailCategory', { label })}</Body>
              <Body style={styles.detailLine}>{t('detailActivityTypeQuiz', { type: questionTypeLabel(q.type) })}</Body>
              <Body style={styles.detailLine}>{t('detailQuestionCount', { num: activityNum, total: levelSizeNow, level })}</Body>
              <BodyStrong style={styles.detailLine}>{t('levelScoreLine', { points: levelNow.points, max: levelNow.maxPoints, done: levelNow.done, of: levelNow.of })}</BodyStrong>
              {queued && <Caption style={styles.queuedLine}>{t('offlineQueuedNote')}</Caption>}
            </View>
            <Button
              label={t('proceedOtherActivityAnswer')}
              onPress={handleContinue}
              color={cat.base}
              shadowColor={cat.dark}
              style={styles.fullWidthButton}
            />
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  deductionLine: { color: tokens.color.dangerInk, textAlign: 'center', marginTop: -tokens.space.sm, marginBottom: tokens.space.md },
  body: { padding: tokens.space.xl, alignItems: 'center' },
  hintCard: { width: '100%', alignItems: 'center' },
  hintChip: {
    width: 48,
    height: 48,
    borderRadius: tokens.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: tokens.space.sm,
  },
  hintLabel: { marginBottom: tokens.space.sm },
  // The card centres its children, so the picture's wrapper is stretched to
  // the card's width for the picture's `width: '100%'` to mean something.
  hintImageWrap: { alignSelf: 'stretch' },
  hintImage: {
    width: '100%',
    height: 160,
    borderRadius: tokens.radius.md,
    marginBottom: tokens.space.md,
    backgroundColor: tokens.color.surfaceSunken,
  },
  hintText: { marginBottom: tokens.space.lg, textAlign: 'left', alignSelf: 'stretch' },
  questionCard: { width: '100%' },
  questionText: { marginBottom: tokens.space.lg, textAlign: 'center' },
  choicesWrap: { gap: tokens.space.sm },
  choiceRowFaded: { opacity: 0.45 },
  scoringRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: tokens.space.sm, marginTop: tokens.space.lg },
  scoringText: { color: tokens.color.inkMuted },
  choiceRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
    borderWidth: 2,
    borderRadius: tokens.radius.lg,
    paddingHorizontal: tokens.space.lg,
    backgroundColor: tokens.color.surface,
  },
  choiceChip: {
    width: 32,
    height: 32,
    borderRadius: tokens.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceChipText: { color: tokens.color.onDark },
  choiceText: { flex: 1, fontFamily: tokens.font.bodyBold },
  identificationWrap: { gap: tokens.space.lg, width: '100%' },
  textInput: {
    minHeight: 56,
    borderWidth: 2,
    borderColor: tokens.color.border,
    borderRadius: tokens.radius.lg,
    paddingHorizontal: tokens.space.lg,
    backgroundColor: tokens.color.surface,
    color: tokens.color.ink,
    ...typeScale.body,
  },
  enumHelper: { marginBottom: -tokens.space.xs },
  enumRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  enumIndexBadge: {
    width: 28,
    height: 28,
    borderRadius: tokens.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  enumIndexText: { color: tokens.color.onDark },
  enumInput: { flex: 1 },
  fullWidthButton: { width: '100%' },
  backButton: {
    alignSelf: 'center',
    flexDirection: 'row',
    minHeight: tokens.hit.min,
    alignItems: 'center',
    justifyContent: 'center',
    gap: tokens.space.xs,
    backgroundColor: tokens.color.ink,
    paddingVertical: tokens.space.sm,
    paddingHorizontal: tokens.space.xl,
    borderRadius: tokens.radius.pill,
    marginBottom: tokens.space.lg,
  },
  backButtonText: { color: tokens.color.onDark },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: tokens.color.ink, opacity: 0.6 },
  sheetCard: {
    width: '100%',
    borderTopLeftRadius: tokens.radius.sheet,
    borderTopRightRadius: tokens.radius.sheet,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomWidth: 0,
    alignItems: 'center',
    paddingBottom: tokens.space.xxl,
  },
  sheetHandle: {
    width: 44,
    height: 5,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.border,
    marginBottom: tokens.space.lg,
  },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, marginBottom: tokens.space.lg },
  sheetTitleIcon: {
    width: 40,
    height: 40,
    borderRadius: tokens.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: { color: tokens.color.successInk, textAlign: 'center' },
  timeUpTitle: { color: tokens.color.dangerInk, textAlign: 'center' },
  detailBlock: { width: '100%', marginBottom: tokens.space.lg, gap: tokens.space.xs },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  detailLine: { color: tokens.color.inkBody },
  flagLine: { color: tokens.color.dangerInk },
  queuedLine: { color: tokens.color.inkMuted, fontStyle: 'italic', marginTop: tokens.space.xs },
  loadingText: { marginTop: tokens.space.sm, color: tokens.color.inkMuted },
});
