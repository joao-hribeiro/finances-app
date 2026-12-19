import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { FixedExpenseModal } from '@/components/FixedExpenseModal';
import { FixedPaymentAmountModal } from '@/components/FixedPaymentAmountModal';
import { PeriodFilter } from '@/components/PeriodFilter';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import { setFixedExpenseActive } from '@/services/financeService';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type { FixedExpense, FixedExpenseMonthItem } from '@/types/finance';
import { formatBRL } from '@/utils/currency';
import { formatMonthLabel } from '@/utils/dates';

export default function FixosScreen() {
  const { isMobile, isDesktop } = useResponsive();
  const {
    dateRange,
    selectPreset,
    setCustomDateRange,
    shiftPeriod,
    resetToCurrentMonth,
    selectedMonth,
    isSingleMonth,
    periodLabel,
    fixedExpenses,
    fixedPeriodItems,
    categoriesMap,
    periodSummary,
    loading,
    refreshing,
    refreshAll,
    toggleFixedPayment,
    updateFixedMonthAmount,
  } = useFinance();

  const [fixedModalVisible, setFixedModalVisible] = useState(false);
  const [editingFixed, setEditingFixed] = useState<FixedExpense | null>(null);
  const [amountModalItem, setAmountModalItem] = useState<FixedExpenseMonthItem | null>(
    null
  );
  const [showInactive, setShowInactive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const inactiveFixed = useMemo(
    () => fixedExpenses.filter((f) => !f.is_active),
    [fixedExpenses]
  );

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, FixedExpenseMonthItem[]>();
    for (const item of fixedPeriodItems) {
      const list = groups.get(item.monthKey);
      if (list) list.push(item);
      else groups.set(item.monthKey, [item]);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [fixedPeriodItems]);

  const progressPct =
    periodSummary.fixedTotalCount > 0
      ? (periodSummary.fixedPaidCount / periodSummary.fixedTotalCount) * 100
      : 0;

  const handleTogglePaid = async (item: FixedExpenseMonthItem) => {
    setActionError(null);
    try {
      await toggleFixedPayment(item);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Não foi possível atualizar o status de pagamento.'
      );
    }
  };

  const handleReactivate = async (fe: FixedExpense) => {
    setActionError(null);
    try {
      await setFixedExpenseActive(fe.id, true);
      await refreshAll({ silent: true });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao reativar gasto fixo.');
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.container,
        isDesktop && styles.containerDesktop,
        !isDesktop && styles.containerMobile,
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refreshAll()}
          tintColor={colors.textPrimary}
        />
      }
    >
      {/* Cabeçalho */}
      <View style={[styles.header, isMobile && styles.headerMobile]}>
        <View style={styles.headerLeft}>
          <Text style={styles.pageTitle}>Gastos fixos</Text>
          <PeriodFilter
            dateRange={dateRange}
            onShift={shiftPeriod}
            onSelectPreset={selectPreset}
            onSelectCustomRange={setCustomDateRange}
            onResetCurrentMonth={resetToCurrentMonth}
            compact={isMobile}
          />
        </View>

        <Pressable
          onPress={() => {
            setEditingFixed(null);
            setFixedModalVisible(true);
          }}
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressedDark]}
        >
          <Plus size={15} color="#FFFFFF" strokeWidth={2} />
          <Text style={styles.primaryBtnText}>Novo fixo</Text>
        </Pressable>
      </View>

      {/* Resumo compacto */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryGrid}>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>
              {isSingleMonth ? 'Total fixo do mês' : 'Total fixo no período'}
            </Text>
            <Text style={[styles.summaryValue, tabularNumsStyle]}>
              {formatBRL(periodSummary.fixedExpensesTotal)}
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>Pago</Text>
            <Text
              style={[
                styles.summaryValue,
                tabularNumsStyle,
                periodSummary.fixedPaidTotal > 0 && { color: colors.positive },
              ]}
            >
              {formatBRL(periodSummary.fixedPaidTotal)}
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>Pendente</Text>
            <Text style={[styles.summaryValue, tabularNumsStyle]}>
              {formatBRL(periodSummary.fixedPendingTotal)}
            </Text>
          </View>
        </View>

        {periodSummary.fixedTotalCount > 0 && (
          <View style={styles.progressSection}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
            </View>
            <Text style={[styles.progressCaption, tabularNumsStyle]}>
              {periodSummary.fixedPaidCount} de {periodSummary.fixedTotalCount} pagos em{' '}
              {periodLabel}
            </Text>
          </View>
        )}
      </View>

      {actionError && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{actionError}</Text>
        </View>
      )}

      {/* Lista de gastos fixos */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.textPrimary} />
          <Text style={styles.emptyText}>Carregando gastos fixos...</Text>
        </View>
      ) : fixedPeriodItems.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {fixedExpenses.length === 0
              ? 'Nenhum gasto fixo cadastrado'
              : 'Nenhum gasto fixo neste período'}
          </Text>
          <Text style={styles.emptyText}>
            {fixedExpenses.length === 0
              ? 'Cadastre despesas recorrentes como aluguel, internet, academia e assinaturas para acompanhar o que já foi pago em cada mês.'
              : 'Ajuste o período selecionado ou cadastre um novo gasto fixo.'}
          </Text>
          <Pressable
            onPress={() => {
              setEditingFixed(null);
              setFixedModalVisible(true);
            }}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressedDark]}
          >
            <Plus size={15} color="#FFFFFF" strokeWidth={2} />
            <Text style={styles.primaryBtnText}>Cadastrar gasto fixo</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.groupsList}>
          {groupedByMonth.map(([monthKey, items]) => {
            const groupPaidCount = items.filter((i) => i.isPaid).length;
            return (
              <View key={monthKey} style={styles.monthGroup}>
                {groupedByMonth.length > 1 && (
                  <Text style={[styles.monthGroupHeader, tabularNumsStyle]}>
                    {formatMonthLabel(monthKey)} · {groupPaidCount}/{items.length} pagos
                  </Text>
                )}
                <View style={styles.listCard}>
                  {items.map((item, idx) => {
                    const { fixedExpense, category, effectiveAmount, isPaid, isOverridden } = item;
                    return (
                      <View
                        key={`${item.monthKey}-${fixedExpense.id}`}
                        style={[styles.row, idx > 0 && styles.rowBorder]}
                      >
                        {/* Checkbox otimista */}
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityLabel={`Marcar ${fixedExpense.title} como pago`}
                          accessibilityState={{ checked: isPaid }}
                          hitSlop={10}
                          onPress={() => void handleTogglePaid(item)}
                          style={({ pressed }) => [
                            styles.checkbox,
                            isPaid && styles.checkboxPaid,
                            pressed && styles.checkboxPressed,
                          ]}
                        >
                          {isPaid && <Check size={14} color="#FFFFFF" strokeWidth={2.5} />}
                        </Pressable>

                        <View style={styles.iconCircle}>
                          <CategoryIcon
                            name={category?.icon}
                            size={15}
                            color={isPaid ? colors.positive : colors.textSecondary}
                          />
                        </View>

                        <Pressable
                          onPress={() => void handleTogglePaid(item)}
                          style={styles.body}
                        >
                          <Text
                            style={[styles.itemTitle, isPaid && styles.itemTitlePaid]}
                            numberOfLines={1}
                          >
                            {fixedExpense.title}
                          </Text>
                          <View style={styles.metaRow}>
                            <Text style={styles.metaText} numberOfLines={1}>
                              {category?.name ?? 'Sem categoria'} · Dia{' '}
                              {String(fixedExpense.due_day).padStart(2, '0')}
                            </Text>
                            {isOverridden && (
                              <View style={styles.overrideBadge}>
                                <Text style={styles.overrideBadgeText}>Ajustado no mês</Text>
                              </View>
                            )}
                            {!fixedExpense.is_active && (
                              <View style={styles.overrideBadge}>
                                <Text style={styles.overrideBadgeText}>Inativo</Text>
                              </View>
                            )}
                          </View>
                        </Pressable>

                        <View style={styles.rightCol}>
                          <Pressable
                            onPress={() => setAmountModalItem(item)}
                            style={({ pressed }) => [styles.amountBtn, pressed && styles.pressedMuted]}
                          >
                            <Text
                              style={[
                                styles.itemAmount,
                                tabularNumsStyle,
                                isPaid && { color: colors.positive },
                              ]}
                            >
                              {formatBRL(effectiveAmount)}
                            </Text>
                            <SlidersHorizontal
                              size={12}
                              color={colors.textMuted}
                              strokeWidth={1.75}
                            />
                          </Pressable>

                          <View style={styles.rowActions}>
                            <Text style={[styles.statusBadgeText, isPaid && { color: colors.positive }]}>
                              {isPaid ? 'Pago' : 'Pendente'}
                            </Text>
                            <Pressable
                              accessibilityLabel={`Editar cadastro de ${fixedExpense.title}`}
                              hitSlop={6}
                              onPress={() => {
                                setEditingFixed(fixedExpense);
                                setFixedModalVisible(true);
                              }}
                              style={({ pressed }) => [styles.editBtn, pressed && styles.pressedMuted]}
                            >
                              <Pencil size={13} color={colors.textSecondary} strokeWidth={1.75} />
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Dica discreta */}
      {fixedPeriodItems.length > 0 && (
        <Text style={styles.hintText}>
          {groupedByMonth.length > 1
            ? 'Toque no valor de uma conta para ajustá-la apenas naquele mês (ex.: conta de luz variável), sem alterar o cadastro padrão.'
            : `Toque no valor de uma conta para ajustá-la apenas em ${formatMonthLabel(groupedByMonth[0][0])} (ex.: conta de luz variável), sem alterar o cadastro padrão.`}
        </Text>
      )}

      {/* Seção recolhível para gastos fixos inativos */}
      {inactiveFixed.length > 0 && (
        <View style={styles.inactiveCard}>
          <Pressable
            onPress={() => setShowInactive((v) => !v)}
            style={styles.inactiveHeader}
          >
            <Text style={styles.inactiveTitle}>
              Gastos fixos desativados ({inactiveFixed.length})
            </Text>
            {showInactive ? (
              <ChevronUp size={16} color={colors.textSecondary} />
            ) : (
              <ChevronDown size={16} color={colors.textSecondary} />
            )}
          </Pressable>

          {showInactive && (
            <View style={styles.inactiveList}>
              {inactiveFixed.map((fe) => {
                const cat = categoriesMap.get(fe.category_id);
                return (
                  <View key={fe.id} style={styles.inactiveRow}>
                    <View style={styles.iconCircle}>
                      <CategoryIcon name={cat?.icon} size={14} color={colors.textMuted} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inactiveItemTitle}>{fe.title}</Text>
                      <Text style={[styles.metaText, tabularNumsStyle]}>
                        {formatBRL(fe.default_amount)} · Dia {String(fe.due_day).padStart(2, '0')}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => void handleReactivate(fe)}
                      style={({ pressed }) => [styles.reactivateBtn, pressed && styles.pressedMuted]}
                    >
                      <RotateCcw size={13} color={colors.textPrimary} strokeWidth={1.75} />
                      <Text style={styles.reactivateText}>Reativar</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}

      <FixedExpenseModal
        visible={fixedModalVisible}
        editing={editingFixed}
        onClose={() => {
          setFixedModalVisible(false);
          setEditingFixed(null);
        }}
      />

      <FixedPaymentAmountModal
        visible={Boolean(amountModalItem)}
        monthKey={amountModalItem?.monthKey ?? selectedMonth}
        item={amountModalItem}
        onClose={() => setAmountModalItem(null)}
        onSaveAmount={updateFixedMonthAmount}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    gap: 16,
  },
  containerDesktop: {
    paddingHorizontal: 28,
    paddingVertical: 26,
  },
  containerMobile: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  headerMobile: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    flexWrap: 'wrap',
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  primaryBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 16,
    gap: 14,
  },
  summaryGrid: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryCol: {
    flex: 1,
    gap: 3,
    paddingHorizontal: 4,
  },
  summaryDivider: {
    width: 1,
    height: 34,
    backgroundColor: colors.border,
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  progressSection: {
    gap: 6,
  },
  progressTrack: {
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.full,
    backgroundColor: colors.positive,
  },
  progressCaption: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  errorBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    padding: 12,
  },
  errorText: {
    fontSize: 13,
    color: colors.negative,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 380,
  },
  groupsList: {
    gap: 16,
  },
  monthGroup: {
    gap: 6,
  },
  monthGroupHeader: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    paddingHorizontal: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  listCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxPaid: {
    backgroundColor: colors.positive,
    borderColor: colors.positive,
  },
  checkboxPressed: {
    opacity: 0.7,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  itemTitlePaid: {
    color: colors.textSecondary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  metaText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  overrideBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
  },
  overrideBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  amountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  itemAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
  },
  editBtn: {
    width: 24,
    height: 24,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintText: {
    fontSize: 12,
    color: colors.textMuted,
    paddingHorizontal: 4,
  },
  inactiveCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  inactiveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  inactiveTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  inactiveList: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  inactiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  inactiveItemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  reactivateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  reactivateText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
});
