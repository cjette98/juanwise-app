import React, { useEffect, useMemo, useRef } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { useStudentResults, ActivityResult, isPass, netPoints } from '@/features/results/context/student-results-context';
import { useUser } from '@/features/auth/context/user-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { toNum, toBool } from '@/shared/lib/params';
import { Screen, ScreenHeader, Card, Button, Icon, MedalBadge, Pill, StarRow, H3, Body, BodyStrong, Caption, Label } from '@/shared/components/ui';
import { MAX_ATTEMPTS } from '@/features/learning/lib/attempt-rules';
import { timeBudgetFor } from '@/features/results/lib/game-limits';
import {
  activityNumbers,
  firstAttemptPace,
  levelMaxPoints,
  levelMedalForPoints,
  type LevelMedal,
} from '@/features/results/lib/quiz-sizes';
import { useLevelSize } from '@/features/learning/context/class-content-context';
import { tokens } from '@/shared/theme/tokens';
import { useLanguage, type TranslationKey } from '@/shared/i18n/language-context';
import { useSound } from '@/shared/audio/sound-context';
import { getCategoryMeta } from '@/shared/content/category-meta';
import { activityNaming } from '@/features/learning/lib/activity-naming';

function medalLabelKey(medal: LevelMedal): TranslationKey {
  if (medal === 'gold') return 'goldMedal';
  if (medal === 'silver') return 'silverMedal';
  if (medal === 'bronze') return 'bronzeMedal';
  return 'noMedalYet';
}

// Same gold/silver/bronze branching starsForMedal always had — now returns
// the star count for <StarRow> instead of an "⭐⭐⭐ 3 Stars" string.
function starsForMedal(medal: ActivityResult['medal']) {
  if (medal === 'gold') return 3;
  if (medal === 'silver') return 2;
  if (medal === 'bronze') return 1;
  return 0;
}

// Question format is determined by Level (Level 1 = MC, 2-3 = Identification,
// 4-5 = Enumeration) — see quizContent.ts getQuizQuestion().
function questionTypeKey(level: number): TranslationKey {
  if (level === 1) return 'typeMC';
  if (level <= 3) return 'typeID';
  return 'enumShort';
}

// Jigsaw piece count is determined by Activity number within the level
// (Activity 1-2 = 6pcs, 3-4 = 9pcs, 5-6 = 12pcs) — see ActivityListScreen.tsx.
function getJigsawPieceCount(activityNum: number) {
  if (activityNum <= 2) return 6;
  if (activityNum <= 4) return 9;
  return 12;
}

// Per-activity timer duration by activity type (60 s for both since the
// client's 2026-11-07 clarification). Used for the level's total-time cap.
function maxTimePerActivity(activityType: string) {
  return timeBudgetFor(activityType === 'jigsaw' ? 'jigsaw' : 'quiz');
}

function formatTime(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const mm = Math.floor(s / 60).toString().padStart(2, '0');
  const ss = (s % 60).toString().padStart(2, '0');
  return `${mm}:${ss}`;
}

export default function LevelSummaryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    category: string;
    label: string;
    color: string;
    activityType: 'quiz' | 'jigsaw';
    level: string;
    viewStudentName?: string;
    /** The viewed student's uid; matched before the name, since names can repeat. */
    viewStudentUid?: string;
    readOnly?: string;
  }>();
  const { category, color, activityType, viewStudentName } = params;
  const { t } = useLanguage();
  const label = t(getCategoryMeta(category).labelKey) || params.label;
  const level = toNum(params.level, 1);
  const readOnly = toBool(params.readOnly);
  const { name: loggedInName, uid: loggedInUid } = useUser();
  const studentName = viewStudentName || loggedInName;
  const studentUid = params.viewStudentUid || (viewStudentName ? undefined : loggedInUid);
  const isReadOnly = !!readOnly;
  const { getFilteredResults } = useStudentResults();
  // 6, or a quiz level's N with the teacher's custom questions.
  const size = useLevelSize(category, activityType, level);
  const maxPoints = levelMaxPoints(size);

  // Every attempt (pass + fail) this student has made on this category /
  // level, oldest first — connected directly to what ActivityPlayScreen
  // recorded via addResult().
  const attempts = useMemo(
    () =>
      getFilteredResults({ category, activityType, level })
        .filter((r) => (studentUid ? r.uid === studentUid : r.studentName === studentName))
        .sort((a, b) => a.timestamp - b.timestamp),
    [getFilteredResults, category, activityType, level, studentName, studentUid]
  );

  const perActivity = useMemo(() => {
    return activityNumbers(size).map((num) => {
      const forActivity = attempts.filter((a) => a.activityNum === num);
      const firstAttempt = forActivity[0] || null;
      // The attempt that actually unlocked this activity.
      const passingAttempt = [...forActivity].reverse().find(isPass) || null;
      return {
        num,
        firstAttempt,
        passingAttempt,
        netPoints: netPoints(forActivity),
        exhausted: !passingAttempt && forActivity.length >= MAX_ATTEMPTS,
        firstAttemptCorrect: !!firstAttempt && isPass(firstAttempt),
      };
    });
  }, [attempts, size]);

  const allComplete = perActivity.every((a) => !!a.passingAttempt || a.exhausted);

  // Fanfare once when the summary opens with all of them finished — the ref keeps
  // later re-renders (results refreshing) from replaying it. A teacher viewing
  // a student's summary did not just finish anything, so it stays quiet.
  const { playSfx } = useSound();
  const completeSoundPlayed = useRef(false);
  useEffect(() => {
    if (allComplete && !isReadOnly && !completeSoundPlayed.current) {
      completeSoundPlayed.current = true;
      playSfx('complete');
    }
  }, [allComplete, isReadOnly, playSfx]);

  const totalPoints = Math.max(0, perActivity.reduce((sum, a) => sum + a.netPoints, 0));
  const totalTime = perActivity.reduce((sum, a) => sum + (a.passingAttempt?.timeUsed ?? 0), 0);
  const totalTimeCap = maxTimePerActivity(activityType) * size;
  const levelMedal = levelMedalForPoints(totalPoints, maxPoints);

  const firstAttemptCorrectCount = perActivity.filter((a) => a.firstAttemptCorrect).length;
  const firstAttemptWrongCount = size - firstAttemptCorrectCount;

  const pace = firstAttemptPace(firstAttemptCorrectCount, size);
  const classification = t(pace === 'fast' ? 'classFast' : pace === 'moderate' ? 'classModerate' : 'classSlow');
  // Same thresholds as `classification` — only the bolt icon's tint changes
  // per tier now, instead of an ⚡ / 🙂 / 🐢 emoji.
  const classificationTint =
    pace === 'fast' ? tokens.color.success : pace === 'moderate' ? tokens.color.warning : tokens.color.danger;

  const handleProceed = () => {
    if (level < 5) {
      router.replace({ pathname: '/activity-list', params: { category, label, color, activityType, level: level + 1 } });
    } else {
      router.replace({ pathname: '/level-map', params: { category, label, color, activityType } });
    }
  };

  const handleBack = () => {
    router.back();
  };

  return (
    <Screen>
      <ScreenHeader
        title={t('levelDashLabel', { level, label })}
        subtitle={t('studentNameLine', { name: studentName })}
        color={tokens.color.success}
        right={
          <Pill
            label={isReadOnly ? t('summaryWord') : allComplete ? t('completeWord') : t('inProgressWord')}
            tone="translucent"
          />
        }
      >
        <View style={styles.medalRow}>
          <View style={styles.medalDisc}>
            <MedalBadge tier={levelMedal} size={26} mutedColor={tokens.color.inkDisabled} />
          </View>
          <View style={styles.medalTextWrap}>
            <BodyStrong style={styles.medalLabelText}>{t(medalLabelKey(levelMedal))}</BodyStrong>
            <Caption style={styles.medalPointsText}>{t('pointsOutOfNinety', { points: totalPoints, max: maxPoints })}</Caption>
          </View>
        </View>
      </ScreenHeader>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.statsRow}>
          <Card style={styles.statCard}>
            <Icon name="star" size={20} color={tokens.color.gold} filled />
            <BodyStrong>{totalPoints}</BodyStrong>
            <Caption>{t('pointsOutOf', { max: maxPoints })}</Caption>
          </Card>
          <Card style={styles.statCard}>
            <Icon name="clock" size={20} color={tokens.color.inkMuted} />
            <BodyStrong>{totalTime}s</BodyStrong>
            <Caption>{t('ofSeconds', { seconds: totalTimeCap })}</Caption>
          </Card>
          <Card style={styles.statCard}>
            <Icon name="check" size={20} color={tokens.color.success} strokeWidth={3} />
            <BodyStrong>{firstAttemptCorrectCount}/{size}</BodyStrong>
            <Caption>{t('firstAttemptStat')}</Caption>
          </Card>
        </View>

        <Card style={styles.classificationCard}>
          <View style={styles.classificationIconWrap}>
            <Icon name="bolt" size={22} color={classificationTint} filled />
          </View>
          <View style={styles.classificationTextWrap}>
            <Label>{t('learnerClassification')}</Label>
            <H3>{classification}</H3>
            <Caption>
              {t('firstAttemptBreakdown', { correct: firstAttemptCorrectCount, wrong: firstAttemptWrongCount, total: size })}
            </Caption>
          </View>
        </Card>

        <View style={styles.activitySection}>
          <Label style={styles.sectionLabel}>{t('perActivityResults')}</Label>
          {perActivity.map((a) => {
            const p = a.passingAttempt;
            const typeLabel =
              activityType === 'jigsaw'
                ? t('jigsawPcs', { n: getJigsawPieceCount(a.num) })
                : t(questionTypeKey(level));
            const notStarted = !p && !a.firstAttempt;
            const statusText = p
              ? typeof p.requiredCount === 'number'
                ? t('passedWithCount', { correct: p.correctCount ?? 0, required: p.requiredCount })
                : t('passedWord')
              : a.exhausted
                ? t('outOfTries')
                : notStarted
                  ? t('notYetWord')
                  : t('retryWord');
            const statusTint = p ? tokens.color.successInk : notStarted ? tokens.color.inkMuted : tokens.color.dangerInk;
            return (
              <Card key={a.num} style={styles.activityRow}>
                <View style={styles.activityRowLeft}>
                  <BodyStrong numberOfLines={1}>{t(activityNaming(activityType).numShort, { num: a.num })}</BodyStrong>
                  <Caption numberOfLines={1}>{typeLabel}</Caption>
                </View>
                <View style={styles.activityRowMid}>
                  {p ? <StarRow earned={starsForMedal(p.medal)} size={14} /> : <Caption>—</Caption>}
                  <Caption>{p ? formatTime(p.timeUsed) : '—'}</Caption>
                </View>
                <View style={styles.activityRowRight}>
                  <View style={styles.statusChip}>
                    <Icon
                      name={p ? 'check' : a.exhausted ? 'close' : notStarted ? 'minus' : 'refresh'}
                      size={13}
                      color={statusTint}
                      strokeWidth={2.6}
                    />
                    <Caption style={{ color: statusTint }} numberOfLines={1}>
                      {statusText}
                    </Caption>
                  </View>
                  <BodyStrong style={[styles.activityPoints, a.netPoints < 0 && styles.deduction]}>{t('pointsSuffixShort', { points: a.netPoints })}</BodyStrong>
                </View>
              </Card>
            );
          })}
        </View>

        {!allComplete && (
          <Card style={styles.warningCard}>
            <Icon name="flag" size={18} color={tokens.color.dangerInk} />
            <Body style={styles.warningText}>{t('incompleteLevelWarning')}</Body>
          </Card>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {isReadOnly ? (
          <Button label={t('backToSummary')} onPress={handleBack} color={color} icon="chevronLeft" />
        ) : !allComplete ? (
          // Opened part-way through the level (Adjustment 3, item 5).
          <Button label={t('backToActivities')} onPress={handleBack} color={color} icon="chevronLeft" />
        ) : (
          <Button
            label={level < 5 ? t('proceedNextLevelUnlock', { n: level + 1 }) : t('proceedToLevelMap')}
            onPress={handleProceed}
            color={color}
            icon="chevronRight"
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  medalRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md, marginTop: tokens.space.md },
  medalDisc: {
    width: 52,
    height: 52,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.onDarkChip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  medalTextWrap: { flex: 1, gap: 1 },
  medalLabelText: { color: tokens.color.onDark },
  medalPointsText: { color: tokens.color.onDarkMuted },
  body: { padding: tokens.space.lg, gap: tokens.space.md },
  statsRow: { flexDirection: 'row', gap: tokens.space.sm },
  statCard: { flex: 1, alignItems: 'center', gap: tokens.space.xs, paddingVertical: tokens.space.md },
  classificationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
    backgroundColor: tokens.color.goldSoft,
    borderColor: tokens.color.gold,
  },
  classificationIconWrap: {
    width: 44,
    height: 44,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  classificationTextWrap: { flex: 1, gap: 2 },
  activitySection: { gap: tokens.space.sm },
  sectionLabel: { marginBottom: tokens.space.xs },
  activityRow: { flexDirection: 'row', alignItems: 'center', padding: tokens.space.md, gap: tokens.space.sm },
  activityRowLeft: { flex: 1.3, gap: 2 },
  activityRowMid: { flex: 1, alignItems: 'flex-start', gap: 4 },
  activityRowRight: { flex: 1.4, alignItems: 'flex-end', gap: 4 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  activityPoints: { color: tokens.color.points },
  deduction: { color: tokens.color.danger },
  warningCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    backgroundColor: tokens.color.dangerSoft,
    borderColor: tokens.color.dangerBorder,
  },
  warningText: { flex: 1, color: tokens.color.dangerInk },
  footer: { paddingHorizontal: tokens.space.lg, paddingBottom: tokens.space.lg, paddingTop: tokens.space.sm },
});
