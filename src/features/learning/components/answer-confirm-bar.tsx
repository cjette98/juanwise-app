import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Caption, ProgressBar } from '@/shared/components/ui';
import { tokens } from '@/shared/theme/tokens';
import { ANSWER_WINDOW_SECONDS } from '@/features/learning/lib/answer-window';
import { useLanguage } from '@/shared/i18n/language-context';

/**
 * Answer Mode's confirm bar: the seconds left to change the chosen answer, a
 * draining bar for players who do not read the number, and the Confirm button.
 * It only draws the window — the countdown and what confirming does belong to
 * the play screen, which owns the state machine in `answer-window.ts`.
 */
export function AnswerConfirmBar({
  secondsLeft,
  onConfirm,
  disabled = false,
  color,
  shadowColor,
}: {
  secondsLeft: number;
  onConfirm: () => void;
  disabled?: boolean;
  color: string;
  shadowColor: string;
}) {
  const { t } = useLanguage();
  const low = secondsLeft <= 3;
  return (
    <View style={styles.wrap}>
      <Caption
        style={[styles.hint, low && styles.hintLow]}
        accessibilityLiveRegion="polite"
      >
        {t('answerWindowHint', { n: secondsLeft })}
      </Caption>
      <ProgressBar value={secondsLeft / ANSWER_WINDOW_SECONDS} color={low ? tokens.color.danger : color} height={7} />
      <Button
        label={t('confirmAnswerBtn')}
        onPress={onConfirm}
        disabled={disabled}
        color={color}
        shadowColor={shadowColor}
        icon="check"
        style={styles.button}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', gap: tokens.space.sm, marginTop: tokens.space.lg },
  hint: { textAlign: 'center' },
  hintLow: { color: tokens.color.dangerInk },
  button: { width: '100%', marginTop: tokens.space.xs },
});
