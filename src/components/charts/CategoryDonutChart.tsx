import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useResponsive } from '@/hooks/useResponsive';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type { CategoryBreakdownItem } from '@/types/finance';
import { formatBRL, formatPercent } from '@/utils/currency';
import { CategoryIcon } from '../CategoryIcon';

interface CategoryDonutChartProps {
  items: CategoryBreakdownItem[];
  total: number;
}

export function CategoryDonutChart({ items, total }: CategoryDonutChartProps) {
  const { isMobile } = useResponsive();

  if (items.length === 0 || total <= 0) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyText}>
          Nenhum gasto registrado neste período para exibir a distribuição por categoria.
        </Text>
      </View>
    );
  }

  const size = isMobile ? 168 : 184;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let cumulativeOffset = 0;

  return (
    <View style={[styles.container, !isMobile && styles.containerRow]}>
      {/* Rosca SVG */}
      <View style={styles.chartWrap}>
        <Svg width={size} height={size}>
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={colors.surfaceMuted}
            strokeWidth={strokeWidth}
            fill="none"
          />
          {items.map((item) => {
            const fraction = item.amount / total;
            const segLength = Math.max(0, fraction * circumference);
            const dashOffset = -cumulativeOffset;
            cumulativeOffset += segLength;

            return (
              <Circle
                key={item.categoryId}
                cx={center}
                cy={center}
                r={radius}
                stroke={item.color}
                strokeWidth={strokeWidth}
                fill="none"
                strokeDasharray={`${segLength} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${center} ${center})`}
              />
            );
          })}
        </Svg>
        <View style={[styles.centerLabel, { width: size - strokeWidth * 2.4 }]}>
          <Text style={styles.centerCaption}>Total</Text>
          <Text
            style={[styles.centerAmount, tabularNumsStyle]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatBRL(total)}
          </Text>
        </View>
      </View>

      {/* Lista ordenada do maior para o menor */}
      <View style={styles.list}>
        {items.map((item) => (
          <View key={item.categoryId} style={styles.row}>
            <View style={styles.rowHeader}>
              <View style={styles.rowLeft}>
                <View style={[styles.swatch, { backgroundColor: item.color }]} />
                <CategoryIcon name={item.icon} size={14} color={colors.textSecondary} />
                <Text style={styles.rowName} numberOfLines={1}>
                  {item.name}
                </Text>
              </View>
              <View style={styles.rowRight}>
                <Text style={[styles.rowAmount, tabularNumsStyle]}>
                  {formatBRL(item.amount)}
                </Text>
                <Text style={[styles.rowPercent, tabularNumsStyle]}>
                  {formatPercent(item.percentage)}
                </Text>
              </View>
            </View>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${Math.min(100, Math.max(2, item.percentage))}%`,
                    backgroundColor: item.color,
                  },
                ]}
              />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 20,
    alignItems: 'center',
  },
  containerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 28,
  },
  chartWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  centerLabel: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  centerCaption: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  centerAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  list: {
    flex: 1,
    width: '100%',
    gap: 12,
  },
  row: {
    gap: 5,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  swatch: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  rowName: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  rowAmount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  rowPercent: {
    fontSize: 12,
    color: colors.textSecondary,
    minWidth: 42,
    textAlign: 'right',
  },
  barTrack: {
    height: 5,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: radii.full,
  },
  emptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
