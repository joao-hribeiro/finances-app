import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react-native';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { DateRange, PeriodPreset } from '@/types/finance';
import {
  brDateToIso,
  diffDaysInclusive,
  formatDateRangeDetail,
  formatDateRangeLabel,
  getCalendarGridDays,
  getMonthKeyFromIsoDate,
  getMonthKeysBetween,
  getMonthRange,
  getTodayIsoDate,
  isoToBrDate,
  maskBrDateInput,
  MONTH_NAMES_PT,
  MONTH_SHORT_PT,
  parseIsoDate,
} from '@/utils/dates';

interface PeriodFilterProps {
  dateRange: DateRange;
  onShift: (direction: -1 | 1) => void;
  onSelectPreset: (preset: Exclude<PeriodPreset, 'custom'>) => void;
  onSelectCustomRange: (startDate: string, endDate: string) => void;
  onResetCurrentMonth: () => void;
  compact?: boolean;
}

const PRESET_OPTIONS: Array<{
  key: Exclude<PeriodPreset, 'custom'>;
  label: string;
}> = [
  { key: 'this_month', label: 'Este mês' },
  { key: 'last_month', label: 'Mês passado' },
  { key: 'last_7_days', label: 'Últimos 7 dias' },
  { key: 'last_30_days', label: 'Últimos 30 dias' },
  { key: 'last_3_months', label: 'Últimos 3 meses' },
  { key: 'last_6_months', label: 'Últimos 6 meses' },
  { key: 'this_year', label: 'Este ano' },
  { key: 'last_year', label: 'Ano passado' },
];

const WEEKDAY_LABELS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

type CustomMode = 'dates' | 'months';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function PeriodFilter({
  dateRange,
  onShift,
  onSelectPreset,
  onSelectCustomRange,
  onResetCurrentMonth,
  compact = false,
}: PeriodFilterProps) {
  const [modalVisible, setModalVisible] = useState(false);
  const [customMode, setCustomMode] = useState<CustomMode>('dates');

  const [draftStartIso, setDraftStartIso] = useState(dateRange.startDate);
  const [draftEndIso, setDraftEndIso] = useState(dateRange.endDate);
  const [startBrInput, setStartBrInput] = useState(isoToBrDate(dateRange.startDate));
  const [endBrInput, setEndBrInput] = useState(isoToBrDate(dateRange.endDate));
  const [pickingEndDay, setPickingEndDay] = useState(false);
  const [pickingEndMonth, setPickingEndMonth] = useState(false);
  const [anchorMonthKey, setAnchorMonthKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const initialEndParsed = parseIsoDate(dateRange.endDate) ?? parseIsoDate(getTodayIsoDate())!;
  const [viewYear, setViewYear] = useState(initialEndParsed.year);
  const [viewMonth1, setViewMonth1] = useState(initialEndParsed.month);
  const [monthGridYear, setMonthGridYear] = useState(initialEndParsed.year);

  const todayIso = getTodayIsoDate();
  const isThisMonth = dateRange.preset === 'this_month';

  const openModal = () => {
    setDraftStartIso(dateRange.startDate);
    setDraftEndIso(dateRange.endDate);
    setStartBrInput(isoToBrDate(dateRange.startDate));
    setEndBrInput(isoToBrDate(dateRange.endDate));
    setPickingEndDay(false);
    setPickingEndMonth(false);
    setAnchorMonthKey(null);
    setError(null);
    const parsedEnd = parseIsoDate(dateRange.endDate) ?? parseIsoDate(todayIso)!;
    setViewYear(parsedEnd.year);
    setViewMonth1(parsedEnd.month);
    setMonthGridYear(parsedEnd.year);
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    setError(null);
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || !modalVisible) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalVisible]);

  const calendarCells = useMemo(
    () => getCalendarGridDays(viewYear, viewMonth1),
    [viewYear, viewMonth1]
  );

  const draftSummaryText = useMemo(() => {
    const startIso = brDateToIso(startBrInput);
    const endIso = brDateToIso(endBrInput);
    if (!startIso || !endIso) return null;
    const normStart = startIso <= endIso ? startIso : endIso;
    const normEnd = startIso <= endIso ? endIso : startIso;
    const days = diffDaysInclusive(normStart, normEnd);
    const months = getMonthKeysBetween(normStart, normEnd).length;
    const isWholeMonths =
      normStart.slice(8, 10) === '01' &&
      normEnd === getMonthRange(getMonthKeyFromIsoDate(normEnd)).end;

    if (isWholeMonths) {
      return `${formatDateRangeDetail(normStart, normEnd)} · ${months} ${
        months === 1 ? 'mês' : 'meses'
      }`;
    }
    return `${formatDateRangeDetail(normStart, normEnd)} · ${days} ${
      days === 1 ? 'dia' : 'dias'
    }`;
  }, [startBrInput, endBrInput]);

  const handlePresetTap = (preset: Exclude<PeriodPreset, 'custom'>) => {
    onSelectPreset(preset);
    closeModal();
  };

  const handleStartInputChange = (raw: string) => {
    const masked = maskBrDateInput(raw);
    setStartBrInput(masked);
    setError(null);
    const iso = brDateToIso(masked);
    if (iso) {
      setDraftStartIso(iso);
      setPickingEndDay(false);
      const parsed = parseIsoDate(iso);
      if (parsed) {
        setViewYear(parsed.year);
        setViewMonth1(parsed.month);
      }
    }
  };

  const handleEndInputChange = (raw: string) => {
    const masked = maskBrDateInput(raw);
    setEndBrInput(masked);
    setError(null);
    const iso = brDateToIso(masked);
    if (iso) {
      setDraftEndIso(iso);
      setPickingEndDay(false);
      const parsed = parseIsoDate(iso);
      if (parsed) {
        setViewYear(parsed.year);
        setViewMonth1(parsed.month);
      }
    }
  };

  const handleDayPress = (iso: string) => {
    setError(null);
    if (!pickingEndDay) {
      setDraftStartIso(iso);
      setDraftEndIso(iso);
      setStartBrInput(isoToBrDate(iso));
      setEndBrInput(isoToBrDate(iso));
      setPickingEndDay(true);
    } else {
      const nextStart = iso < draftStartIso ? iso : draftStartIso;
      const nextEnd = iso < draftStartIso ? draftStartIso : iso;
      setDraftStartIso(nextStart);
      setDraftEndIso(nextEnd);
      setStartBrInput(isoToBrDate(nextStart));
      setEndBrInput(isoToBrDate(nextEnd));
      setPickingEndDay(false);
    }
  };

  const handleMonthPress = (month1: number) => {
    setError(null);
    const clickedKey = `${monthGridYear}-${pad2(month1)}`;
    if (!pickingEndMonth || !anchorMonthKey) {
      const { start, end } = getMonthRange(clickedKey);
      setAnchorMonthKey(clickedKey);
      setDraftStartIso(start);
      setDraftEndIso(end);
      setStartBrInput(isoToBrDate(start));
      setEndBrInput(isoToBrDate(end));
      setPickingEndMonth(true);
    } else {
      const startKey = clickedKey < anchorMonthKey ? clickedKey : anchorMonthKey;
      const endKey = clickedKey < anchorMonthKey ? anchorMonthKey : clickedKey;
      const nextStart = getMonthRange(startKey).start;
      const nextEnd = getMonthRange(endKey).end;
      setDraftStartIso(nextStart);
      setDraftEndIso(nextEnd);
      setStartBrInput(isoToBrDate(nextStart));
      setEndBrInput(isoToBrDate(nextEnd));
      setPickingEndMonth(false);
      setAnchorMonthKey(null);
    }
  };

  const shiftCalendarMonth = (delta: -1 | 1) => {
    const dt = new Date(viewYear, viewMonth1 - 1 + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth1(dt.getMonth() + 1);
  };

  const handleApply = () => {
    const startIso = brDateToIso(startBrInput);
    const endIso = brDateToIso(endBrInput);

    if (!startIso) {
      setError('Informe uma data inicial válida no formato DD/MM/AAAA.');
      return;
    }
    if (!endIso) {
      setError('Informe uma data final válida no formato DD/MM/AAAA.');
      return;
    }
    if (startIso > endIso) {
      setError('A data inicial deve ser menor ou igual à data final.');
      return;
    }
    const spanMonths = getMonthKeysBetween(startIso, endIso).length;
    if (spanMonths > 120) {
      setError('O período máximo permitido é de 10 anos (120 meses).');
      return;
    }

    onSelectCustomRange(startIso, endIso);
    closeModal();
  };

  const draftRangeStartKey = getMonthKeyFromIsoDate(draftStartIso);
  const draftRangeEndKey = getMonthKeyFromIsoDate(draftEndIso);
  const rangeMin = draftStartIso <= draftEndIso ? draftStartIso : draftEndIso;
  const rangeMax = draftStartIso <= draftEndIso ? draftEndIso : draftStartIso;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.selector, compact && styles.selectorCompact]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Período anterior"
          onPress={() => onShift(-1)}
          hitSlop={6}
          style={({ pressed }) => [
            styles.arrowBtn,
            compact && styles.arrowBtnCompact,
            pressed && styles.pressed,
          ]}
        >
          <ChevronLeft size={compact ? 16 : 18} color={colors.textPrimary} strokeWidth={1.75} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Selecionar período"
          onPress={openModal}
          style={({ pressed }) => [
            styles.centerBtn,
            compact && styles.centerBtnCompact,
            pressed && styles.pressed,
          ]}
        >
          {!compact && (
            <Calendar size={14} color={colors.textSecondary} strokeWidth={1.75} />
          )}
          <Text
            style={[styles.label, compact && styles.labelCompact]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {formatDateRangeLabel(dateRange, { compact })}
          </Text>
          <ChevronDown size={13} color={colors.textSecondary} strokeWidth={1.75} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Próximo período"
          onPress={() => onShift(1)}
          hitSlop={6}
          style={({ pressed }) => [
            styles.arrowBtn,
            compact && styles.arrowBtnCompact,
            pressed && styles.pressed,
          ]}
        >
          <ChevronRight size={compact ? 16 : 18} color={colors.textPrimary} strokeWidth={1.75} />
        </Pressable>
      </View>

      {!isThisMonth && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar para este mês"
          onPress={onResetCurrentMonth}
          style={({ pressed }) => [
            styles.todayPill,
            compact && styles.todayPillCompact,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.todayText}>{compact ? 'Hoje' : 'Este mês'}</Text>
        </Pressable>
      )}

      <Modal
        visible={modalVisible}
        transparent
        animationType={Platform.OS === 'web' ? 'fade' : 'slide'}
        onRequestClose={closeModal}
      >
        <Pressable
          style={[styles.backdrop, Platform.OS !== 'web' && styles.backdropMobile]}
          onPress={closeModal}
        >
          <Pressable
            style={[styles.sheet, Platform.OS !== 'web' && styles.sheetMobile]}
            onPress={(e) => {
              if (Platform.OS === 'web') e.stopPropagation();
            }}
          >
            {/* Header */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderText}>
                <Text style={styles.modalTitle}>Filtrar período</Text>
                <Text style={[styles.modalSubtitle, tabularNumsStyle]}>
                  Ativo: {formatDateRangeDetail(dateRange.startDate, dateRange.endDate)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fechar"
                onPress={closeModal}
                hitSlop={8}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              >
                <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalContent}
            >
              {/* Atalhos rápidos */}
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Atalhos rápidos</Text>
                <View style={styles.presetsGrid}>
                  {PRESET_OPTIONS.map((item) => {
                    const active = dateRange.preset === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => handlePresetTap(item.key)}
                        style={({ pressed }) => [
                          styles.presetChip,
                          active && styles.presetChipActive,
                          pressed && !active && styles.pressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            active && styles.presetChipTextActive,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Período personalizado */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionLabel}>Período personalizado</Text>
                  <View style={styles.segmented}>
                    <Pressable
                      onPress={() => {
                        setCustomMode('dates');
                        setPickingEndDay(false);
                      }}
                      style={[
                        styles.segItem,
                        customMode === 'dates' && styles.segItemActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segLabel,
                          customMode === 'dates' && styles.segLabelActive,
                        ]}
                      >
                        Por datas
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setCustomMode('months');
                        setPickingEndMonth(false);
                        setAnchorMonthKey(null);
                        const parsed = parseIsoDate(draftEndIso);
                        if (parsed) setMonthGridYear(parsed.year);
                      }}
                      style={[
                        styles.segItem,
                        customMode === 'months' && styles.segItemActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segLabel,
                          customMode === 'months' && styles.segLabelActive,
                        ]}
                      >
                        Por meses
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {customMode === 'dates' ? (
                  <>
                    <View style={styles.dateInputsRow}>
                      <View style={styles.dateInputCol}>
                        <Text style={styles.inputLabel}>Data inicial</Text>
                        <TextInput
                          value={startBrInput}
                          onChangeText={handleStartInputChange}
                          placeholder="DD/MM/AAAA"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="number-pad"
                          maxLength={10}
                          style={[styles.dateInput, tabularNumsStyle, webNoOutline]}
                        />
                      </View>
                      <View style={styles.dateInputCol}>
                        <Text style={styles.inputLabel}>Data final</Text>
                        <TextInput
                          value={endBrInput}
                          onChangeText={handleEndInputChange}
                          placeholder="DD/MM/AAAA"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="number-pad"
                          maxLength={10}
                          style={[styles.dateInput, tabularNumsStyle, webNoOutline]}
                        />
                      </View>
                    </View>

                    {/* Mini calendário apenas no desktop/tablet para manter o mobile simples */}
                    {!compact && (
                      <View style={styles.calendarBox}>
                        <View style={styles.calHeader}>
                          <Pressable
                            accessibilityLabel="Mês anterior no calendário"
                            onPress={() => shiftCalendarMonth(-1)}
                            hitSlop={6}
                            style={({ pressed }) => [styles.calNavBtn, pressed && styles.pressed]}
                          >
                            <ChevronLeft size={16} color={colors.textPrimary} strokeWidth={1.75} />
                          </Pressable>
                          <Text style={styles.calTitle}>
                            {MONTH_NAMES_PT[viewMonth1 - 1]} {viewYear}
                          </Text>
                          <Pressable
                            accessibilityLabel="Próximo mês no calendário"
                            onPress={() => shiftCalendarMonth(1)}
                            hitSlop={6}
                            style={({ pressed }) => [styles.calNavBtn, pressed && styles.pressed]}
                          >
                            <ChevronRight size={16} color={colors.textPrimary} strokeWidth={1.75} />
                          </Pressable>
                        </View>

                        <View style={styles.weekRow}>
                          {WEEKDAY_LABELS.map((wd, idx) => (
                            <View key={idx} style={styles.weekCell}>
                              <Text style={styles.weekLabel}>{wd}</Text>
                            </View>
                          ))}
                        </View>

                        <View style={styles.daysGrid}>
                          {calendarCells.map((cell) => {
                            const isStart = cell.iso === rangeMin;
                            const isEnd = cell.iso === rangeMax;
                            const isBoundary = isStart || isEnd;
                            const inRange = cell.iso > rangeMin && cell.iso < rangeMax;
                            const isToday = cell.iso === todayIso;

                            return (
                              <Pressable
                                key={cell.iso}
                                onPress={() => handleDayPress(cell.iso)}
                                style={[
                                  styles.dayCell,
                                  inRange && styles.dayCellInRange,
                                  isBoundary && styles.dayCellBoundary,
                                  isToday && !isBoundary && styles.dayCellToday,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.dayText,
                                    tabularNumsStyle,
                                    !cell.inMonth && styles.dayTextMuted,
                                    isToday && !isBoundary && styles.dayTextToday,
                                    isBoundary && styles.dayTextBoundary,
                                  ]}
                                >
                                  {cell.day}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        <Text style={styles.calHint}>
                          {pickingEndDay
                            ? 'Agora toque na data final do intervalo.'
                            : 'Toque em uma data inicial e depois na data final.'}
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <View style={styles.calendarBox}>
                    <View style={styles.calHeader}>
                      <Pressable
                        accessibilityLabel="Ano anterior"
                        onPress={() => setMonthGridYear((y) => y - 1)}
                        hitSlop={6}
                        style={({ pressed }) => [styles.calNavBtn, pressed && styles.pressed]}
                      >
                        <ChevronLeft size={16} color={colors.textPrimary} strokeWidth={1.75} />
                      </Pressable>
                      <Text style={[styles.calTitle, tabularNumsStyle]}>{monthGridYear}</Text>
                      <Pressable
                        accessibilityLabel="Próximo ano"
                        onPress={() => setMonthGridYear((y) => y + 1)}
                        hitSlop={6}
                        style={({ pressed }) => [styles.calNavBtn, pressed && styles.pressed]}
                      >
                        <ChevronRight size={16} color={colors.textPrimary} strokeWidth={1.75} />
                      </Pressable>
                    </View>

                    <View style={styles.monthsRows}>
                      {[0, 4, 8].map((rowStart) => (
                        <View key={rowStart} style={styles.monthsRow}>
                          {MONTH_SHORT_PT.slice(rowStart, rowStart + 4).map((label, offset) => {
                            const month1 = rowStart + offset + 1;
                            const key = `${monthGridYear}-${pad2(month1)}`;
                            const minKey =
                              draftRangeStartKey <= draftRangeEndKey
                                ? draftRangeStartKey
                                : draftRangeEndKey;
                            const maxKey =
                              draftRangeStartKey <= draftRangeEndKey
                                ? draftRangeEndKey
                                : draftRangeStartKey;
                            const isBoundary = key === minKey || key === maxKey;
                            const inRange = key > minKey && key < maxKey;

                            return (
                              <Pressable
                                key={key}
                                onPress={() => handleMonthPress(month1)}
                                style={({ pressed }) => [
                                  styles.monthCell,
                                  inRange && styles.monthCellInRange,
                                  isBoundary && styles.monthCellBoundary,
                                  pressed && !isBoundary && styles.pressed,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.monthCellText,
                                    inRange && styles.monthCellTextInRange,
                                    isBoundary && styles.monthCellTextBoundary,
                                  ]}
                                >
                                  {label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ))}
                    </View>

                    <Text style={styles.calHint}>
                      {pickingEndMonth && anchorMonthKey
                        ? 'Agora toque no mês final (pode mudar de ano).'
                        : 'Toque no mês inicial e depois no mês final.'}
                    </Text>
                  </View>
                )}

                {draftSummaryText && (
                  <View style={styles.summaryStrip}>
                    <Text style={[styles.summaryStripText, tabularNumsStyle]}>
                      {draftSummaryText}
                    </Text>
                  </View>
                )}

                {error && (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}
              </View>
            </ScrollView>

            {/* Footer */}
            <View style={styles.footer}>
              <Pressable
                onPress={closeModal}
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Text style={styles.cancelText}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={handleApply}
                style={({ pressed }) => [styles.applyBtn, pressed && styles.pressedDark]}
              >
                <Text style={styles.applyText}>Aplicar período</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    maxWidth: '100%',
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
    maxWidth: '100%',
    flexShrink: 1,
  },
  selectorCompact: {
    height: 36,
    paddingHorizontal: 2,
  },
  arrowBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  arrowBtnCompact: {
    width: 28,
    height: 28,
  },
  centerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: radii.sm,
    minWidth: 140,
    flexShrink: 1,
  },
  centerBtnCompact: {
    minWidth: 0,
    paddingHorizontal: 6,
    gap: 4,
    height: 28,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
    flexShrink: 1,
  },
  labelCompact: {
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
    flexShrink: 0,
  },
  todayPillCompact: {
    height: 30,
    paddingHorizontal: 10,
  },
  todayText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  pressed: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  backdropMobile: {
    justifyContent: 'flex-end',
    padding: 0,
  },
  sheet: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '92%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sheetMobile: {
    maxWidth: '100%',
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomWidth: 0,
    maxHeight: '92%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 12,
  },
  modalHeaderText: {
    flex: 1,
    gap: 2,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  modalSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalContent: {
    padding: 18,
    gap: 18,
  },
  section: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  presetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  presetChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 2,
  },
  segItem: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.sm,
  },
  segItemActive: {
    backgroundColor: colors.surface,
  },
  segLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  segLabelActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  dateInputsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dateInputCol: {
    flex: 1,
    gap: 5,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  dateInput: {
    height: 40,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    fontSize: 14,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  calendarBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    padding: 12,
    gap: 10,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calNavBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekCell: {
    width: '14.2857%',
    alignItems: 'center',
    paddingVertical: 2,
  },
  weekLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
  },
  dayCellInRange: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 0,
  },
  dayCellBoundary: {
    backgroundColor: colors.primary,
    borderRadius: radii.sm,
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  dayText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  dayTextMuted: {
    color: colors.textMuted,
  },
  dayTextToday: {
    fontWeight: '700',
  },
  dayTextBoundary: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  monthsRows: {
    gap: 8,
  },
  monthsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  monthCell: {
    flex: 1,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCellInRange: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.borderStrong,
  },
  monthCellBoundary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  monthCellText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  monthCellTextInRange: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  monthCellTextBoundary: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  calHint: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
  },
  summaryStrip: {
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: 'center',
  },
  summaryStripText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  errorBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    padding: 10,
  },
  errorText: {
    fontSize: 13,
    color: colors.negative,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cancelBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  applyBtn: {
    flex: 1,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
