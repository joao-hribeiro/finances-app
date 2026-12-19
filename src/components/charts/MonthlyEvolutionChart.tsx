import React, { useEffect, useState } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type { MonthlyEvolutionPoint } from '@/types/finance';
import { formatBRL, formatCompactBRL } from '@/utils/currency';

interface MonthlyEvolutionChartProps {
  points: MonthlyEvolutionPoint[];
  selectedMonthKey: string;
}

export function MonthlyEvolutionChart({
  points,
  selectedMonthKey,
}: MonthlyEvolutionChartProps) {
  const [containerWidth, setContainerWidth] = useState<number>(320);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  useEffect(() => {
    if (focusedKey && !points.some((p) => p.monthKey === focusedKey)) {
      setFocusedKey(null);
    }
  }, [points, focusedKey]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextW = Math.floor(event.nativeEvent.layout.width);
    if (nextW > 120 && Math.abs(nextW - containerWidth) > 1) {
      setContainerWidth(nextW);
    }
  };

  const maxValue = Math.max(
    1,
    ...points.map((p) => Math.max(p.income, p.expenses))
  );
  const hasAnyData = points.some((p) => p.income > 0 || p.expenses > 0);

  const chartHeight = 176;
  const padTop = 12;
  const padBottom = 26;
  const padLeft = 48;
  const padRight = 8;
  const plotWidth = Math.max(80, containerWidth - padLeft - padRight);
  const plotHeight = chartHeight - padTop - padBottom;

  const groupWidth = plotWidth / Math.max(1, points.length);
  const barGap = points.length > 8 ? 2 : 4;
  const barWidth = Math.max(4, Math.min(18, (groupWidth - (points.length > 8 ? 6 : 14)) / 2));
  const thinLabels = points.length > 8 && containerWidth < 400;

  const gridTicks = [0, 0.5, 1];
  const activePoint =
    points.find((p) => p.monthKey === focusedKey) ??
    points.find((p) => p.monthKey === selectedMonthKey) ??
    points[points.length - 1];

  return (
    <View style={styles.wrapper} onLayout={handleLayout}>
      {/* Legenda compacta */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: colors.charts.income }]} />
          <Text style={styles.legendText}>Receitas</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: colors.charts.expense }]} />
          <Text style={styles.legendText}>Gastos</Text>
        </View>
      </View>

      {!hasAnyData ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Adicione receitas, gastos ou fixos para acompanhar a evolução mensal.
          </Text>
        </View>
      ) : (
        <>
          <Svg width={containerWidth} height={chartHeight}>
            {/* Linhas de grade horizontais e eixo Y */}
            {gridTicks.map((tick) => {
              const value = maxValue * tick;
              const y = padTop + plotHeight - plotHeight * tick;
              return (
                <React.Fragment key={tick}>
                  <Line
                    x1={padLeft}
                    y1={y}
                    x2={containerWidth - padRight}
                    y2={y}
                    stroke={tick === 0 ? colors.borderStrong : colors.border}
                    strokeWidth={1}
                    strokeDasharray={tick === 0 ? undefined : '3,3'}
                  />
                  <SvgText
                    x={padLeft - 6}
                    y={y + 4}
                    fontSize={10}
                    fill={colors.textMuted}
                    textAnchor="end"
                  >
                    {formatCompactBRL(value)}
                  </SvgText>
                </React.Fragment>
              );
            })}

            {/* Pares de barras por mês */}
            {points.map((point, idx) => {
              const groupCenter = padLeft + groupWidth * idx + groupWidth / 2;
              const incomeH = (point.income / maxValue) * plotHeight;
              const expenseH = (point.expenses / maxValue) * plotHeight;
              const isSelected = point.monthKey === activePoint?.monthKey;

              const incomeX = groupCenter - barWidth - barGap / 2;
              const expenseX = groupCenter + barGap / 2;
              const baseY = padTop + plotHeight;

              return (
                <React.Fragment key={point.monthKey}>
                  {isSelected && (
                    <Rect
                      x={padLeft + groupWidth * idx + 2}
                      y={padTop - 4}
                      width={Math.max(4, groupWidth - 4)}
                      height={plotHeight + 4}
                      rx={6}
                      fill={colors.surfaceSubtle}
                    />
                  )}
                  <Rect
                    x={incomeX}
                    y={baseY - incomeH}
                    width={barWidth}
                    height={Math.max(incomeH > 0 ? 2 : 0, incomeH)}
                    rx={3}
                    fill={isSelected ? colors.charts.income : colors.charts.incomeMuted}
                  />
                  <Rect
                    x={expenseX}
                    y={baseY - expenseH}
                    width={barWidth}
                    height={Math.max(expenseH > 0 ? 2 : 0, expenseH)}
                    rx={3}
                    fill={isSelected ? colors.charts.expense : colors.charts.expenseMuted}
                  />
                  {(!thinLabels || idx % 2 === 0 || idx === points.length - 1 || isSelected) && (
                    <SvgText
                      x={groupCenter}
                      y={chartHeight - 8}
                      fontSize={thinLabels ? 9 : 11}
                      fontWeight={isSelected ? '700' : '400'}
                      fill={isSelected ? colors.textPrimary : colors.textSecondary}
                      textAnchor="middle"
                    >
                      {point.shortLabel}
                    </SvgText>
                  )}
                </React.Fragment>
              );
            })}
          </Svg>

          {/* Seletor discreto clicável para ver os números exatos */}
          {points.length > 6 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.monthButtonsScroll}
            >
              {points.map((point) => {
                const active = point.monthKey === activePoint?.monthKey;
                return (
                  <Pressable
                    key={point.monthKey}
                    onPress={() => setFocusedKey(point.monthKey)}
                    style={[
                      styles.monthChip,
                      styles.monthChipScroll,
                      active && styles.monthChipActive,
                    ]}
                  >
                    <Text
                      style={[styles.monthChipText, active && styles.monthChipTextActive]}
                    >
                      {point.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.monthButtons}>
              {points.map((point) => {
                const active = point.monthKey === activePoint?.monthKey;
                return (
                  <Pressable
                    key={point.monthKey}
                    onPress={() => setFocusedKey(point.monthKey)}
                    style={[styles.monthChip, active && styles.monthChipActive]}
                  >
                    <Text
                      style={[styles.monthChipText, active && styles.monthChipTextActive]}
                    >
                      {point.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {activePoint && (
            <View style={styles.detailStrip}>
              <Text style={styles.detailMonth}>{activePoint.fullLabel}</Text>
              <View style={styles.detailValues}>
                <Text style={[styles.detailItem, tabularNumsStyle]}>
                  Rec. {formatBRL(activePoint.income)}
                </Text>
                <Text style={styles.detailDot}>·</Text>
                <Text style={[styles.detailItem, tabularNumsStyle]}>
                  Gastos {formatBRL(activePoint.expenses)}
                </Text>
                <Text style={styles.detailDot}>·</Text>
                <Text
                  style={[
                    styles.detailItem,
                    styles.detailBalance,
                    tabularNumsStyle,
                    activePoint.balance > 0 && { color: colors.positive },
                    activePoint.balance < 0 && { color: colors.negative },
                  ]}
                >
                  Saldo {formatBRL(activePoint.balance)}
                </Text>
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 10,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  legendText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  monthButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  monthButtonsScroll: {
    flexDirection: 'row',
    gap: 4,
    paddingRight: 4,
  },
  monthChip: {
    flex: 1,
    height: 26,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  monthChipScroll: {
    flex: 0,
    minWidth: 48,
    paddingHorizontal: 8,
  },
  monthChipActive: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.border,
  },
  monthChipText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
  },
  monthChipTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  detailStrip: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    gap: 3,
  },
  detailMonth: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  detailValues: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  detailItem: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  detailDot: {
    fontSize: 12,
    color: colors.textMuted,
  },
  detailBalance: {
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
