import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { colors, radii } from '@/theme/tokens';
import { formatMonthLabel, getCurrentMonthKey } from '@/utils/dates';

interface MonthSelectorProps {
  monthKey: string;
  onPrev: () => void;
  onNext: () => void;
  onResetToday: () => void;
  compact?: boolean;
}

export function MonthSelector({
  monthKey,
  onPrev,
  onNext,
  onResetToday,
  compact = false,
}: MonthSelectorProps) {
  const isCurrentMonth = monthKey === getCurrentMonthKey();

  return (
    <View style={[styles.wrapper, compact && styles.wrapperCompact]}>
      <View style={styles.selector}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mês anterior"
          onPress={onPrev}
          hitSlop={6}
          style={({ pressed }) => [styles.arrowBtn, pressed && styles.pressed]}
        >
          <ChevronLeft size={18} color={colors.textPrimary} strokeWidth={1.75} />
        </Pressable>

        <Text style={[styles.label, compact && styles.labelCompact]} numberOfLines={1}>
          {formatMonthLabel(monthKey)}
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Próximo mês"
          onPress={onNext}
          hitSlop={6}
          style={({ pressed }) => [styles.arrowBtn, pressed && styles.pressed]}
        >
          <ChevronRight size={18} color={colors.textPrimary} strokeWidth={1.75} />
        </Pressable>
      </View>

      {!isCurrentMonth && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar para o mês atual"
          onPress={onResetToday}
          style={({ pressed }) => [styles.todayPill, pressed && styles.pressed]}
        >
          <Text style={styles.todayText}>Hoje</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  wrapperCompact: {
    flexWrap: 'nowrap',
  },
  selector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    height: 40,
    paddingHorizontal: 4,
  },
  arrowBtn: {
    width: 34,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    minWidth: 128,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  labelCompact: {
    minWidth: 112,
    fontSize: 13,
  },
  todayPill: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  pressed: {
    backgroundColor: colors.surfaceMuted,
  },
});
