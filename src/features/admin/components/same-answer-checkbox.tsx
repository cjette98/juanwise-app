import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Caption, Icon } from '@/shared/components/ui';
import { tokens } from '@/shared/theme/tokens';
import { useLanguage } from '@/shared/i18n/language-context';

/** The "Same answer in English and Tagalog" box shown beneath an answer row. */
export function SameAnswerCheckbox({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const { t } = useLanguage();
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={() => onChange(!checked)}
      activeOpacity={0.7}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
    >
      <View style={[styles.box, checked && styles.boxChecked]}>
        {checked && <Icon name="check" size={12} color={tokens.color.onDark} strokeWidth={3} />}
      </View>
      <Caption style={styles.label}>{t('sameAnswerBothLanguages')}</Caption>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 32, marginTop: -2, marginBottom: 10 },
  box: {
    width: 20,
    height: 20,
    borderRadius: tokens.radius.sm,
    borderWidth: 2,
    borderColor: tokens.color.primary,
    marginRight: tokens.space.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tokens.color.surface,
  },
  boxChecked: { backgroundColor: tokens.color.primary },
  label: { flex: 1, color: '#5C3A21' },
});
