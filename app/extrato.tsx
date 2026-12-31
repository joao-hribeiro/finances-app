import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Copy,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { ConfirmModal, type ConfirmAction } from '@/components/ConfirmModal';
import {
  countActiveExtratoSettings,
  DEFAULT_EXTRATO_VIEW_SETTINGS,
  ExtratoFiltersModal,
  SORT_OPTIONS,
  TYPE_FILTER_OPTIONS,
  type ExtratoViewSettings,
} from '@/components/ExtratoFiltersModal';
import { InvestmentMovementModal } from '@/components/InvestmentMovementModal';
import { PeriodFilter } from '@/components/PeriodFilter';
import { RepeatIncomeModal } from '@/components/RepeatIncomeModal';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import {
  deleteInstallmentSeries,
  deleteInvestmentMovement,
  deleteTransaction,
} from '@/services/financeService';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { InvestmentMovement, Transaction } from '@/types/finance';
import { hexWithAlpha, resolveCategoryColor } from '@/utils/categoryColors';
import { formatBRL } from '@/utils/currency';
import { formatDateHeaderPt } from '@/utils/dates';
import { formatTransactionDisplayTitle } from '@/utils/installments';
import { getInvestmentCategoryMeta } from '@/utils/investments';

type ExtratoItem =
  | { kind: 'transaction'; id: string; date: string; amount: number; tx: Transaction }
  | { kind: 'investment'; id: string; date: string; amount: number; movement: InvestmentMovement };

export default function ExtratoScreen() {
  const { isMobile, isDesktop } = useResponsive();
  const {
    dateRange,
    selectPreset,
    setCustomDateRange,
    shiftPeriod,
    resetToCurrentMonth,
    periodTransactions,
    periodInvestmentMovements,
    investmentsMap,
    categories,
    categoriesMap,
    loading,
    refreshing,
    refreshAll,
    openQuickEntry,
  } = useFinance();

  const [search, setSearch] = useState('');
  const [viewSettings, setViewSettings] = useState<ExtratoViewSettings>(
    DEFAULT_EXTRATO_VIEW_SETTINGS
  );
  const [filtersModalVisible, setFiltersModalVisible] = useState(false);
  const [repeatModalVisible, setRepeatModalVisible] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [deleteInvTarget, setDeleteInvTarget] = useState<InvestmentMovement | null>(null);
  const [editingInvMovement, setEditingInvMovement] = useState<InvestmentMovement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const filterCategories = useMemo(() => {
    const usedIds = new Set(periodTransactions.map((tx) => tx.category_id));
    return categories.filter((cat) => usedIds.has(cat.id) || !cat.is_archived);
  }, [categories, periodTransactions]);

  const filteredItems = useMemo<ExtratoItem[]>(() => {
    const query = search.trim().toLowerCase();
    const { typeFilter, selectedCategoryIds, sortBy } = viewSettings;
    const categorySet =
      selectedCategoryIds.length > 0 ? new Set(selectedCategoryIds) : null;

    const txItems: ExtratoItem[] =
      typeFilter === 'investment'
        ? []
        : periodTransactions
            .filter((tx) => {
              if (typeFilter === 'eventual' && (tx.type !== 'expense' || tx.is_installment)) {
                return false;
              }
              if (typeFilter === 'installment' && !tx.is_installment) {
                return false;
              }
              if (typeFilter === 'income' && tx.type !== 'income') {
                return false;
              }
              if (categorySet && !categorySet.has(tx.category_id)) {
                return false;
              }
              if (query) {
                const displayTitle = formatTransactionDisplayTitle(tx).toLowerCase();
                const catName = (categoriesMap.get(tx.category_id)?.name ?? '').toLowerCase();
                const notes = (tx.notes ?? '').toLowerCase();
                if (
                  !displayTitle.includes(query) &&
                  !catName.includes(query) &&
                  !notes.includes(query)
                ) {
                  return false;
                }
              }
              return true;
            })
            .map((tx) => ({
              kind: 'transaction',
              id: `tx-${tx.id}`,
              date: tx.date,
              amount: Number(tx.amount),
              tx,
            }));

    const invItems: ExtratoItem[] =
      typeFilter === 'eventual' ||
      typeFilter === 'installment' ||
      typeFilter === 'income' ||
      categorySet !== null
        ? []
        : periodInvestmentMovements
            .filter((mov) => {
              if (query) {
                const inv = investmentsMap.get(mov.investment_id);
                const invName = (inv?.name ?? '').toLowerCase();
                const institution = (inv?.institution ?? '').toLowerCase();
                const notes = (mov.notes ?? '').toLowerCase();
                const kindLabel = mov.type === 'contribution' ? 'aporte' : 'resgate';
                if (
                  !invName.includes(query) &&
                  !institution.includes(query) &&
                  !notes.includes(query) &&
                  !kindLabel.includes(query) &&
                  !'investimento'.includes(query)
                ) {
                  return false;
                }
              }
              return true;
            })
            .map((movement) => ({
              kind: 'investment',
              id: `inv-${movement.id}`,
              date: movement.date,
              amount: Number(movement.amount),
              movement,
            }));

    return [...txItems, ...invItems].sort((a, b) => {
      if (sortBy === 'date_asc') {
        return a.date.localeCompare(b.date);
      }
      if (sortBy === 'amount_desc') {
        return b.amount - a.amount || b.date.localeCompare(a.date);
      }
      if (sortBy === 'amount_asc') {
        return a.amount - b.amount || b.date.localeCompare(a.date);
      }
      return b.date.localeCompare(a.date);
    });
  }, [
    periodTransactions,
    periodInvestmentMovements,
    investmentsMap,
    viewSettings,
    search,
    categoriesMap,
  ]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, ExtratoItem[]>();
    for (const item of filteredItems) {
      const key = item.date.slice(0, 10);
      const list = groups.get(key);
      if (list) list.push(item);
      else groups.set(key, [item]);
    }
    const direction = viewSettings.sortBy === 'date_asc' ? 1 : -1;
    return Array.from(groups.entries()).sort(([a], [b]) => direction * a.localeCompare(b));
  }, [filteredItems, viewSettings.sortBy]);

  const filteredNetTotal = useMemo(() => {
    return filteredItems.reduce((sum, item) => {
      if (item.kind !== 'transaction') return sum;
      return sum + (item.tx.type === 'income' ? item.tx.amount : -item.tx.amount);
    }, 0);
  }, [filteredItems]);

  const filteredNetInvested = useMemo(() => {
    return filteredItems.reduce((sum, item) => {
      if (item.kind !== 'investment') return sum;
      return (
        sum + (item.movement.type === 'contribution' ? item.movement.amount : -item.movement.amount)
      );
    }, 0);
  }, [filteredItems]);

  const filteredInvestmentCount = useMemo(
    () => filteredItems.filter((i) => i.kind === 'investment').length,
    [filteredItems]
  );

  const handleDeleteSingle = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteTransaction(deleteTarget.id);
      await refreshAll({ silent: true });
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao excluir lançamento.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteSeries = async () => {
    if (!deleteTarget?.installment_group_id) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteInstallmentSeries(deleteTarget.installment_group_id);
      await refreshAll({ silent: true });
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao excluir série.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteInvestmentMovement = async (revertBalance: boolean) => {
    if (!deleteInvTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteInvestmentMovement(deleteInvTarget.id, { revertBalance });
      await refreshAll({ silent: true });
      setDeleteInvTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Erro ao excluir movimentação.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const confirmActions: ConfirmAction[] = deleteTarget?.is_installment
    ? [
        {
          label: `Excluir apenas esta parcela (${deleteTarget.installment_number}/${deleteTarget.installment_total})`,
          variant: 'destructive',
          onPress: handleDeleteSingle,
        },
        {
          label: `Excluir toda a série (${deleteTarget.installment_total} parcelas)`,
          variant: 'destructive',
          onPress: handleDeleteSeries,
        },
        {
          label: 'Cancelar',
          variant: 'secondary',
          onPress: () => setDeleteTarget(null),
        },
      ]
    : [
        {
          label: 'Excluir lançamento',
          variant: 'destructive',
          onPress: handleDeleteSingle,
        },
        {
          label: 'Cancelar',
          variant: 'secondary',
          onPress: () => setDeleteTarget(null),
        },
      ];

  const activeSettingsCount = countActiveExtratoSettings(viewSettings);
  const hasActiveFilters = Boolean(search.trim()) || activeSettingsCount > 0;

  const activeTypeLabel =
    viewSettings.typeFilter !== 'all'
      ? TYPE_FILTER_OPTIONS.find((opt) => opt.key === viewSettings.typeFilter)?.label
      : null;
  const activeSortLabel =
    viewSettings.sortBy !== 'date_desc'
      ? SORT_OPTIONS.find((opt) => opt.key === viewSettings.sortBy)?.label
      : null;

  const resetAllFilters = () => {
    setSearch('');
    setViewSettings({
      ...DEFAULT_EXTRATO_VIEW_SETTINGS,
      selectedCategoryIds: [],
    });
  };

  const renderExtratoItem = (item: ExtratoItem, idx: number) => {
    if (item.kind === 'investment') {
      const mov = item.movement;
      const inv = investmentsMap.get(mov.investment_id);
      const meta = getInvestmentCategoryMeta(inv?.category);
      const isContribution = mov.type === 'contribution';
      return (
        <View key={item.id} style={[styles.txRow, idx > 0 && styles.txRowBorder]}>
          <View
            style={[
              styles.txIcon,
              {
                backgroundColor: isContribution
                  ? colors.investmentBg
                  : colors.warningBg,
              },
            ]}
          >
            {isContribution ? (
              <ArrowUpRight size={16} color={colors.investment} strokeWidth={2} />
            ) : (
              <ArrowDownLeft size={16} color={colors.warning} strokeWidth={2} />
            )}
          </View>

          <View style={styles.txBody}>
            <Text style={styles.txTitle} numberOfLines={1}>
              {inv?.name ?? 'Ativo removido'}
            </Text>
            <View style={styles.txMetaRow}>
              <Text style={styles.txMetaText} numberOfLines={1}>
                {meta.shortLabel}
              </Text>
              {!viewSettings.groupByDate && (
                <Text style={styles.txDateInline}>
                  · {formatDateHeaderPt(mov.date.slice(0, 10))}
                </Text>
              )}
              <View
                style={[
                  styles.tag,
                  isContribution ? styles.tagContribution : styles.tagRedemption,
                ]}
              >
                <Text
                  style={[
                    styles.tagText,
                    { color: isContribution ? colors.investment : colors.warning },
                  ]}
                >
                  {isContribution ? 'Aporte' : 'Resgate'}
                </Text>
              </View>
            </View>
            {viewSettings.showNotes && mov.notes ? (
              <Text style={styles.txNotes} numberOfLines={1}>
                {mov.notes}
              </Text>
            ) : null}
          </View>

          <View style={styles.txRight}>
            <Text
              style={[
                styles.txAmount,
                tabularNumsStyle,
                { color: isContribution ? colors.investment : colors.warning },
              ]}
            >
              {formatBRL(mov.amount)}
            </Text>
            <View style={styles.txActions}>
              <Pressable
                accessibilityLabel="Editar movimentação de investimento"
                hitSlop={6}
                onPress={() => setEditingInvMovement(mov)}
                style={({ pressed }) => [
                  styles.iconActionBtn,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Pencil size={14} color={colors.textSecondary} strokeWidth={1.75} />
              </Pressable>
              <Pressable
                accessibilityLabel="Excluir movimentação de investimento"
                hitSlop={6}
                onPress={() => {
                  setActionError(null);
                  setDeleteInvTarget(mov);
                }}
                style={({ pressed }) => [
                  styles.iconActionBtn,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Trash2 size={14} color={colors.textSecondary} strokeWidth={1.75} />
              </Pressable>
            </View>
          </View>
        </View>
      );
    }

    const tx = item.tx;
    const cat = categoriesMap.get(tx.category_id);
    const catColor = resolveCategoryColor(cat);
    const isIncome = tx.type === 'income';
    return (
      <View key={item.id} style={[styles.txRow, idx > 0 && styles.txRowBorder]}>
        <View
          style={[
            styles.txIcon,
            { backgroundColor: hexWithAlpha(catColor, '16') },
          ]}
        >
          <CategoryIcon name={cat?.icon} size={16} color={catColor} />
        </View>

        <View style={styles.txBody}>
          <Text style={styles.txTitle} numberOfLines={1}>
            {formatTransactionDisplayTitle(tx)}
          </Text>
          <View style={styles.txMetaRow}>
            <View style={[styles.txCatDot, { backgroundColor: catColor }]} />
            <Text style={styles.txMetaText} numberOfLines={1}>
              {cat?.name ?? 'Sem categoria'}
            </Text>
            {!viewSettings.groupByDate && (
              <Text style={styles.txDateInline}>
                · {formatDateHeaderPt(tx.date.slice(0, 10))}
              </Text>
            )}
            {tx.is_installment && (
              <View style={styles.tag}>
                <Text style={styles.tagText}>Parcelado</Text>
              </View>
            )}
            {isIncome && (
              <View style={[styles.tag, styles.tagIncome]}>
                <Text style={[styles.tagText, { color: colors.positive }]}>
                  Receita
                </Text>
              </View>
            )}
          </View>
          {viewSettings.showNotes && tx.notes ? (
            <Text style={styles.txNotes} numberOfLines={1}>
              {tx.notes}
            </Text>
          ) : null}
        </View>

        <View style={styles.txRight}>
          <Text
            style={[
              styles.txAmount,
              tabularNumsStyle,
              isIncome
                ? { color: colors.positive }
                : { color: colors.negative },
            ]}
          >
            {isIncome ? '+' : '−'} {formatBRL(tx.amount)}
          </Text>
          <View style={styles.txActions}>
            <Pressable
              accessibilityLabel="Editar lançamento"
              hitSlop={6}
              onPress={() => openQuickEntry({ editingTransaction: tx })}
              style={({ pressed }) => [
                styles.iconActionBtn,
                pressed && styles.pressedMuted,
              ]}
            >
              <Pencil size={14} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
            <Pressable
              accessibilityLabel="Excluir lançamento"
              hitSlop={6}
              onPress={() => {
                setActionError(null);
                setDeleteTarget(tx);
              }}
              style={({ pressed }) => [
                styles.iconActionBtn,
                pressed && styles.pressedMuted,
              ]}
            >
              <Trash2 size={14} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.container,
        isDesktop && styles.containerDesktop,
        !isDesktop && styles.containerMobile,
      ]}
      keyboardShouldPersistTaps="handled"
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
          <Text style={styles.pageTitle}>Extrato</Text>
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
          onPress={() => setRepeatModalVisible(true)}
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedMuted]}
        >
          <Copy size={14} color={colors.textPrimary} strokeWidth={1.75} />
          <Text style={styles.secondaryBtnText}>Repetir receitas</Text>
        </Pressable>
      </View>

      {/* Busca e Filtros */}
      <View style={styles.filtersCard}>
        <View style={styles.searchRow}>
          <View style={styles.searchWrap}>
            <Search size={16} color={colors.textMuted} strokeWidth={1.75} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar por nome, categoria ou observação"
              placeholderTextColor={colors.textMuted}
              style={[styles.searchInput, webNoOutline]}
            />
            {Boolean(search) && (
              <Pressable
                accessibilityLabel="Limpar busca"
                onPress={() => setSearch('')}
                hitSlop={8}
              >
                <X size={16} color={colors.textMuted} strokeWidth={1.75} />
              </Pressable>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              activeSettingsCount > 0
                ? `Filtros e exibição (${activeSettingsCount} ativos)`
                : 'Abrir filtros e configurações de exibição'
            }
            onPress={() => setFiltersModalVisible(true)}
            style={({ pressed }) => [
              styles.filterTriggerBtn,
              activeSettingsCount > 0 && styles.filterTriggerBtnActive,
              pressed &&
                (activeSettingsCount > 0
                  ? styles.filterTriggerBtnActivePressed
                  : styles.pressedMuted),
            ]}
          >
            <SlidersHorizontal
              size={17}
              color={
                activeSettingsCount > 0
                  ? colors.primaryText
                  : colors.textPrimary
              }
              strokeWidth={1.85}
            />
            {activeSettingsCount > 0 && (
              <View style={styles.filterBadge}>
                <Text style={[styles.filterBadgeText, tabularNumsStyle]}>
                  {activeSettingsCount}
                </Text>
              </View>
            )}
          </Pressable>
        </View>

        {/* Resumo visual dos filtros ativos */}
        {activeSettingsCount > 0 && (
          <View style={styles.activeChipsRow}>
            {activeTypeLabel && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remover filtro ${activeTypeLabel}`}
                onPress={() =>
                  setViewSettings((prev) => ({ ...prev, typeFilter: 'all' }))
                }
                style={({ pressed }) => [
                  styles.activeChip,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Text style={styles.activeChipText}>{activeTypeLabel}</Text>
                <X size={12} color={colors.textSecondary} strokeWidth={2} />
              </Pressable>
            )}

            {viewSettings.selectedCategoryIds.map((catId) => {
              const cat = categoriesMap.get(catId);
              if (!cat) return null;
              const catColor = resolveCategoryColor(cat);
              return (
                <Pressable
                  key={catId}
                  accessibilityRole="button"
                  accessibilityLabel={`Remover categoria ${cat.name}`}
                  onPress={() =>
                    setViewSettings((prev) => ({
                      ...prev,
                      selectedCategoryIds: prev.selectedCategoryIds.filter(
                        (id) => id !== catId
                      ),
                    }))
                  }
                  style={({ pressed }) => [
                    styles.activeChip,
                    {
                      backgroundColor: hexWithAlpha(catColor, '12'),
                      borderColor: hexWithAlpha(catColor, '44'),
                    },
                    pressed && styles.pressedMuted,
                  ]}
                >
                  <CategoryIcon name={cat.icon} size={12} color={catColor} />
                  <Text style={styles.activeChipText}>{cat.name}</Text>
                  <X size={12} color={colors.textSecondary} strokeWidth={2} />
                </Pressable>
              );
            })}

            {activeSortLabel && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remover ordenação ${activeSortLabel}`}
                onPress={() =>
                  setViewSettings((prev) => ({ ...prev, sortBy: 'date_desc' }))
                }
                style={({ pressed }) => [
                  styles.activeChip,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Text style={styles.activeChipText}>{activeSortLabel}</Text>
                <X size={12} color={colors.textSecondary} strokeWidth={2} />
              </Pressable>
            )}

            {!viewSettings.groupByDate && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reativar agrupamento por dia"
                onPress={() =>
                  setViewSettings((prev) => ({ ...prev, groupByDate: true }))
                }
                style={({ pressed }) => [
                  styles.activeChip,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Text style={styles.activeChipText}>Lista única</Text>
                <X size={12} color={colors.textSecondary} strokeWidth={2} />
              </Pressable>
            )}

            {!viewSettings.showNotes && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Voltar a mostrar observações"
                onPress={() =>
                  setViewSettings((prev) => ({ ...prev, showNotes: true }))
                }
                style={({ pressed }) => [
                  styles.activeChip,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Text style={styles.activeChipText}>Sem observações</Text>
                <X size={12} color={colors.textSecondary} strokeWidth={2} />
              </Pressable>
            )}
          </View>
        )}

        {/* Resumo do filtro */}
        <View style={styles.filterSummaryRow}>
          <Text style={[styles.filterSummaryText, tabularNumsStyle]}>
            {filteredItems.length}{' '}
            {filteredItems.length === 1 ? 'lançamento' : 'lançamentos'}
          </Text>
          <View style={styles.filterSummaryRight}>
            {viewSettings.typeFilter !== 'investment' && (
              <Text
                style={[
                  styles.filterSummaryTotal,
                  tabularNumsStyle,
                  filteredNetTotal > 0 && { color: colors.positive },
                  filteredNetTotal < 0 && { color: colors.negative },
                ]}
              >
                Líquido {formatBRL(filteredNetTotal, { showSign: true })}
              </Text>
            )}
            {filteredInvestmentCount > 0 && (
              <Text
                style={[
                  styles.filterSummaryTotal,
                  tabularNumsStyle,
                  { color: colors.investment },
                ]}
              >
                Investido {formatBRL(filteredNetInvested)}
              </Text>
            )}
            {hasActiveFilters && (
              <Pressable onPress={resetAllFilters}>
                <Text style={styles.clearLink}>Limpar</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      {actionError && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{actionError}</Text>
        </View>
      )}

      {/* Lista cronológica */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.textPrimary} />
          <Text style={styles.emptyText}>Carregando extrato...</Text>
        </View>
      ) : filteredItems.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Nenhum lançamento encontrado</Text>
          <Text style={styles.emptyText}>
            {hasActiveFilters
              ? 'Tente ajustar a busca ou limpar os filtros ativos.'
              : 'Use o botão + para registrar seu primeiro gasto ou receita neste período.'}
          </Text>
        </View>
      ) : viewSettings.groupByDate ? (
        <View style={styles.groupsList}>
          {groupedByDate.map(([dateKey, items]) => (
            <View key={dateKey} style={styles.dayGroup}>
              <Text style={styles.dayHeader}>{formatDateHeaderPt(dateKey)}</Text>
              <View style={styles.dayCard}>
                {items.map((item, idx) => renderExtratoItem(item, idx))}
              </View>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.dayCard}>
          {filteredItems.map((item, idx) => renderExtratoItem(item, idx))}
        </View>
      )}

      <ExtratoFiltersModal
        visible={filtersModalVisible}
        settings={viewSettings}
        categories={filterCategories}
        onApply={setViewSettings}
        onClose={() => setFiltersModalVisible(false)}
      />

      <ConfirmModal
        visible={Boolean(deleteTarget)}
        title={deleteTarget?.is_installment ? 'Excluir compra parcelada' : 'Excluir lançamento'}
        message={
          deleteTarget
            ? deleteTarget.is_installment
              ? `"${formatTransactionDisplayTitle(deleteTarget)}" faz parte de uma compra em ${deleteTarget.installment_total}x. Deseja excluir apenas esta parcela ou todas as parcelas da série?`
              : `Tem certeza que deseja excluir "${deleteTarget.title}" (${formatBRL(deleteTarget.amount)})? Essa ação não pode ser desfeita.`
            : ''
        }
        actions={confirmActions}
        loading={deleting}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />

      <RepeatIncomeModal
        visible={repeatModalVisible}
        onClose={() => setRepeatModalVisible(false)}
      />

      <InvestmentMovementModal
        visible={Boolean(editingInvMovement)}
        editingMovement={editingInvMovement}
        onClose={() => setEditingInvMovement(null)}
      />

      <ConfirmModal
        visible={Boolean(deleteInvTarget)}
        title="Excluir movimentação"
        message={
          deleteInvTarget
            ? `Deseja excluir este ${deleteInvTarget.type === 'contribution' ? 'aporte' : 'resgate'} de ${formatBRL(deleteInvTarget.amount)}? Você pode reverter o ajuste no saldo atual do ativo.`
            : ''
        }
        actions={[
          {
            label: 'Excluir e reverter saldo',
            variant: 'destructive',
            onPress: () => handleDeleteInvestmentMovement(true),
          },
          {
            label: 'Excluir sem alterar saldo',
            variant: 'secondary',
            onPress: () => handleDeleteInvestmentMovement(false),
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setDeleteInvTarget(null),
          },
        ]}
        loading={deleting}
        onClose={() => {
          if (!deleting) setDeleteInvTarget(null);
        }}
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
    paddingBottom: 96,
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
  secondaryBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  filtersCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 14,
    gap: 12,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    padding: 0,
  },
  filterTriggerBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  filterTriggerBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterTriggerBtnActivePressed: {
    backgroundColor: colors.primaryHover,
  },
  filterBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
    lineHeight: 12,
  },
  activeChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  activeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  activeChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  filterSummaryRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  filterSummaryText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  filterSummaryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  filterSummaryTotal: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  clearLink: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    textDecorationLine: 'underline',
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
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  groupsList: {
    gap: 16,
  },
  dayGroup: {
    gap: 6,
  },
  dayHeader: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    paddingHorizontal: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  dayCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  txRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  txIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txBody: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  txTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  txMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  txCatDot: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
  },
  txMetaText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  txDateInline: {
    fontSize: 12,
    color: colors.textMuted,
  },
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
  },
  tagIncome: {
    backgroundColor: colors.positiveBg,
  },
  tagContribution: {
    backgroundColor: colors.investmentBg,
  },
  tagRedemption: {
    backgroundColor: colors.warningBg,
  },
  tagText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  txNotes: {
    fontSize: 12,
    color: colors.textMuted,
  },
  txRight: {
    alignItems: 'flex-end',
    gap: 5,
  },
  txAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  txActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconActionBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
});
