import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import { formatBRL, formatPercent } from '@/utils/currency';

interface BudgetSplitBarProps {
  fixedTotal: number;
  installmentTotal: number;
  eventualTotal: number;
  incomeTotal: number;
}

export function BudgetSplitBar({
  fixedTotal,
  installmentTotal,
  eventualTotal,
  incomeTotal,
}: BudgetSplitBarProps) {
  const totalExpenses = fixedTotal + installmentTotal + eventualTotal;

  if (totalExpenses <= 0) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyText}>
          Sem gastos neste período para calcular a proporção entre fixos e variáveis.
        </Text>
      </View>
    );
  }

  const fixedPct = (fixedTotal / totalExpenses) * 100;
  const installmentPct = (installmentTotal / totalExpenses) * 100;
  const eventualPct = (eventualTotal / totalExpenses) * 100;
  const variableTotal = installmentTotal + eventualTotal;
  const variablePct = (variableTotal / totalExpenses) * 100;

  const committedOfIncome = incomeTotal > 0 ? (totalExpenses / incomeTotal) * 100 : null;

  return (
    <View style={styles.container}>
      {/* Resumo principal Fixos vs Eventuais/Parcelados */}
      <View style={styles.headlineRow}>
        <View style={styles.headlineCol}>
          <Text style={styles.headlineCaption}>Fixos</Text>
          <Text style={[styles.headlineValue, tabularNumsStyle]}>
            {formatPercent(fixedPct, 0)}
          </Text>
        </View>
        <View style={[styles.headlineCol, { alignItems: 'flex-end' }]}>
          <Text style={styles.headlineCaption}>Eventuais + Parcelados</Text>
          <Text style={[styles.headlineValue, tabularNumsStyle]}>
            {formatPercent(variablePct, 0)}
          </Text>
        </View>
      </View>

      {/* Barra segmentada horizontal */}
      <View style={styles.bar}>
        {fixedPct > 0 && (
          <View
            style={[
              styles.segment,
              { flex: fixedPct, backgroundColor: colors.charts.fixed },
            ]}
          />
        )}
        {installmentPct > 0 && (
          <View
            style={[
              styles.segment,
              { flex: installmentPct, backgroundColor: colors.charts.installment },
            ]}
          />
        )}
        {eventualPct > 0 && (
          <View
            style={[
              styles.segment,
              { flex: eventualPct, backgroundColor: colors.charts.eventual },
            ]}
          />
        )}
      </View>

      {/* Legenda detalhada */}
      <View style={styles.legend}>
        <LegendRow
          color={colors.charts.fixed}
          label="Gastos fixos"
          amount={fixedTotal}
          pct={fixedPct}
        />
        <LegendRow
          color={colors.charts.installment}
          label="Parcelados (cartão)"
          amount={installmentTotal}
          pct={installmentPct}
        />
        <LegendRow
          color={colors.charts.eventual}
          label="Eventuais"
          amount={eventualTotal}
          pct={eventualPct}
        />
      </View>

      {committedOfIncome !== null && (
        <View style={styles.incomeFooter}>
          <Text style={styles.incomeLabel}>Orçamento comprometido da receita</Text>
          <Text
            style={[
              styles.incomePct,
              tabularNumsStyle,
              committedOfIncome > 100 && styles.incomeOver,
            ]}
          >
            {formatPercent(committedOfIncome, 1)}
          </Text>
        </View>
      )}
    </View>
  );
}

function LegendRow({
  color,
  label,
  amount,
  pct,
}: {
  color: string;
  label: string;
  amount: number;
  pct: number;
}) {
  return (
    <View style={styles.legendRow}>
      <View style={styles.legendLeft}>
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text style={styles.legendLabel}>{label}</Text>
      </View>
      <View style={styles.legendRight}>
        <Text style={[styles.legendAmount, tabularNumsStyle]}>{formatBRL(amount)}</Text>
        <Text style={[styles.legendPct, tabularNumsStyle]}>{formatPercent(pct, 0)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  headlineRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  headlineCol: {
    gap: 2,
  },
  headlineCaption: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  headlineValue: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  bar: {
    height: 12,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 2,
  },
  segment: {
    height: '100%',
  },
  legend: {
    gap: 8,
    marginTop: 2,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 2,
  },
  legendLabel: {
    fontSize: 13,
    color: colors.textPrimary,
  },
  legendRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  legendAmount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  legendPct: {
    fontSize: 12,
    color: colors.textSecondary,
    minWidth: 32,
    textAlign: 'right',
  },
  incomeFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  incomeLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  incomePct: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  incomeOver: {
    color: colors.negative,
  },
  emptyBox: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
