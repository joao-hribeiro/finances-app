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
  Archive,
  ArchiveRestore,
  Download,
  FileJson,
  FileSpreadsheet,
  Pencil,
  Plus,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { CategoryModal } from '@/components/CategoryModal';
import { PluggySyncCard } from '@/components/PluggySyncCard';
import { StorageConfigCard } from '@/components/StorageConfigCard';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import {
  fetchAllDataForExport,
  setCategoryArchived,
} from '@/services/financeService';
import { colors, radii } from '@/theme/tokens';
import type { Category, ExportScope, TransactionType } from '@/types/finance';
import { hexWithAlpha, resolveCategoryColor } from '@/utils/categoryColors';
import { getMonthKeysBetween } from '@/utils/dates';
import { buildCsvContent, buildJsonContent, exportFile } from '@/utils/exportData';

export default function AjustesScreen() {
  const { isDesktop, isMobile } = useResponsive();
  const {
    dateRange,
    selectedMonth,
    isSingleMonth,
    periodLabel,
    categories,
    categoriesMap,
    periodTransactions,
    fixedExpenses,
    fixedPayments,
    investments,
    periodInvestmentMovements,
    refreshing,
    refreshAll,
  } = useFinance();

  const [catTab, setCatTab] = useState<TransactionType>('expense');
  const [showArchived, setShowArchived] = useState(false);
  const [catModalVisible, setCatModalVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catError, setCatError] = useState<string | null>(null);

  const [exportScope, setExportScope] = useState<ExportScope>('period');
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const visibleCategories = useMemo(() => {
    return categories.filter(
      (cat) => cat.type === catTab && (showArchived || !cat.is_archived)
    );
  }, [categories, catTab, showArchived]);

  const handleToggleArchive = async (cat: Category) => {
    setCatError(null);
    try {
      await setCategoryArchived(cat.id, !cat.is_archived);
      await refreshAll({ silent: true });
    } catch (err) {
      setCatError(
        err instanceof Error ? err.message : 'Não foi possível atualizar a categoria.'
      );
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    setExportFeedback(null);
    try {
      const suffix =
        exportScope === 'period'
          ? isSingleMonth
            ? selectedMonth
            : `${dateRange.startDate}_a_${dateRange.endDate}`
          : 'completo';
      if (exportScope === 'all') {
        const allData = await fetchAllDataForExport();
        const allMap = new Map(allData.categories.map((c) => [c.id, c]));
        if (format === 'csv') {
          const content = buildCsvContent(allData.transactions, allMap);
          const result = await exportFile({
            filename: `finances-app-${suffix}.csv`,
            content,
            mimeType: 'text/csv',
          });
          setExportFeedback({
            type: 'success',
            text:
              result.method === 'download'
                ? 'Arquivo CSV completo baixado com sucesso.'
                : 'CSV completo pronto para compartilhar.',
          });
        } else {
          const content = buildJsonContent({
            scope: 'all',
            monthKey: null,
            ...allData,
          });
          const result = await exportFile({
            filename: `finances-app-${suffix}.json`,
            content,
            mimeType: 'application/json',
          });
          setExportFeedback({
            type: 'success',
            text:
              result.method === 'download'
                ? 'Arquivo JSON completo baixado com sucesso.'
                : 'JSON completo pronto para compartilhar.',
          });
        }
      } else {
        const monthKeysSet = new Set(
          getMonthKeysBetween(dateRange.startDate, dateRange.endDate)
        );
        const periodPayments = fixedPayments.filter((p) => monthKeysSet.has(p.month_key));
        if (format === 'csv') {
          const content = buildCsvContent(periodTransactions, categoriesMap);
          const result = await exportFile({
            filename: `finances-app-${suffix}.csv`,
            content,
            mimeType: 'text/csv',
          });
          setExportFeedback({
            type: 'success',
            text:
              result.method === 'download'
                ? `CSV de ${periodLabel} baixado com sucesso.`
                : `CSV de ${periodLabel} pronto para compartilhar.`,
          });
        } else {
          const content = buildJsonContent({
            scope: 'period',
            monthKey: isSingleMonth ? selectedMonth : null,
            startDate: dateRange.startDate,
            endDate: dateRange.endDate,
            categories,
            transactions: periodTransactions,
            fixedExpenses,
            fixedExpensePayments: periodPayments,
            investments,
            investmentMovements: periodInvestmentMovements,
          });
          const result = await exportFile({
            filename: `finances-app-${suffix}.json`,
            content,
            mimeType: 'application/json',
          });
          setExportFeedback({
            type: 'success',
            text:
              result.method === 'download'
                ? `JSON de ${periodLabel} baixado com sucesso.`
                : `JSON de ${periodLabel} pronto para compartilhar.`,
          });
        }
      }
    } catch (err) {
      setExportFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao exportar dados.',
      });
    } finally {
      setExporting(null);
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
      <View style={styles.header}>
        <Text style={styles.pageTitle}>Ajustes</Text>
      </View>

      <View style={[styles.grid, isMobile && styles.gridStack]}>
        {/* Coluna 1: Categorias */}
        <View style={[styles.card, !isMobile && styles.colWide]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Categorias</Text>
            <Pressable
              onPress={() => {
                setEditingCategory(null);
                setCatModalVisible(true);
              }}
              style={({ pressed }) => [styles.primarySmallBtn, pressed && styles.pressedDark]}
            >
              <Plus size={14} color="#FFFFFF" strokeWidth={2} />
              <Text style={styles.primarySmallText}>Nova</Text>
            </Pressable>
          </View>

          <View style={styles.controlsRow}>
            <View style={styles.segmented}>
              <Pressable
                onPress={() => setCatTab('expense')}
                style={[styles.segItem, catTab === 'expense' && styles.segItemActive]}
              >
                <Text
                  style={[styles.segLabel, catTab === 'expense' && styles.segLabelActive]}
                >
                  Despesas
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setCatTab('income')}
                style={[styles.segItem, catTab === 'income' && styles.segItemActive]}
              >
                <Text
                  style={[styles.segLabel, catTab === 'income' && styles.segLabelActive]}
                >
                  Receitas
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => setShowArchived((v) => !v)}
              style={[styles.toggleChip, showArchived && styles.toggleChipActive]}
            >
              <Text
                style={[
                  styles.toggleChipText,
                  showArchived && styles.toggleChipTextActive,
                ]}
              >
                Mostrar arquivadas
              </Text>
            </Pressable>
          </View>

          {catError && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{catError}</Text>
            </View>
          )}

          {visibleCategories.length === 0 ? (
            <Text style={styles.emptyText}>Nenhuma categoria nesta visualização.</Text>
          ) : (
            <View style={styles.catList}>
              {visibleCategories.map((cat, idx) => {
                const catColor = resolveCategoryColor(cat, idx);
                return (
                <View
                  key={cat.id}
                  style={[styles.catRow, idx > 0 && styles.catRowBorder]}
                >
                  <View
                    style={[
                      styles.catIconWrap,
                      !cat.is_archived && { backgroundColor: hexWithAlpha(catColor, '18') },
                    ]}
                  >
                    <CategoryIcon
                      name={cat.icon}
                      size={16}
                      color={cat.is_archived ? colors.textMuted : catColor}
                    />
                  </View>
                  <View style={styles.catBody}>
                    <View
                      style={[
                        styles.catColorDot,
                        { backgroundColor: cat.is_archived ? colors.borderStrong : catColor },
                      ]}
                    />
                    <Text
                      style={[
                        styles.catName,
                        cat.is_archived && { color: colors.textMuted },
                      ]}
                      numberOfLines={1}
                    >
                      {cat.name}
                    </Text>
                    {cat.is_archived && (
                      <Text style={styles.archivedTag}>Arquivada</Text>
                    )}
                  </View>

                  <View style={styles.catActions}>
                    <Pressable
                      accessibilityLabel={`Editar categoria ${cat.name}`}
                      hitSlop={6}
                      onPress={() => {
                        setEditingCategory(cat);
                        setCatModalVisible(true);
                      }}
                      style={({ pressed }) => [styles.iconBtn, pressed && styles.pressedMuted]}
                    >
                      <Pencil size={15} color={colors.textSecondary} strokeWidth={1.75} />
                    </Pressable>
                    <Pressable
                      accessibilityLabel={
                        cat.is_archived
                          ? `Reativar categoria ${cat.name}`
                          : `Arquivar categoria ${cat.name}`
                      }
                      hitSlop={6}
                      onPress={() => void handleToggleArchive(cat)}
                      style={({ pressed }) => [styles.iconBtn, pressed && styles.pressedMuted]}
                    >
                      {cat.is_archived ? (
                        <ArchiveRestore
                          size={15}
                          color={colors.textSecondary}
                          strokeWidth={1.75}
                        />
                      ) : (
                        <Archive
                          size={15}
                          color={colors.textSecondary}
                          strokeWidth={1.75}
                        />
                      )}
                    </Pressable>
                  </View>
                </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Coluna 2: Nubank, Exportação e Sincronização */}
        <View style={[styles.sideColumn, !isMobile && styles.colNarrow]}>
          {/* Nubank (Meu Pluggy) */}
          <PluggySyncCard />

          {/* Exportar Dados */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Exportar dados</Text>
              <Download size={16} color={colors.textSecondary} strokeWidth={1.75} />
            </View>

            <Text style={styles.cardDescription}>
              Baixe ou compartilhe seus lançamentos em planilha (CSV) ou backup estruturado
              (JSON).
            </Text>

            <View style={styles.segmented}>
              <Pressable
                onPress={() => setExportScope('period')}
                style={[styles.segItem, exportScope === 'period' && styles.segItemActive]}
              >
                <Text
                  style={[
                    styles.segLabel,
                    exportScope === 'period' && styles.segLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {periodLabel}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setExportScope('all')}
                style={[styles.segItem, exportScope === 'all' && styles.segItemActive]}
              >
                <Text
                  style={[
                    styles.segLabel,
                    exportScope === 'all' && styles.segLabelActive,
                  ]}
                >
                  Histórico completo
                </Text>
              </Pressable>
            </View>

            <View style={styles.exportButtons}>
              <Pressable
                disabled={exporting !== null}
                onPress={() => void handleExport('csv')}
                style={({ pressed }) => [
                  styles.exportBtn,
                  pressed && styles.pressedMuted,
                  exporting !== null && styles.disabled,
                ]}
              >
                {exporting === 'csv' ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <>
                    <FileSpreadsheet size={16} color={colors.textPrimary} strokeWidth={1.75} />
                    <Text style={styles.exportBtnText}>Exportar CSV</Text>
                  </>
                )}
              </Pressable>

              <Pressable
                disabled={exporting !== null}
                onPress={() => void handleExport('json')}
                style={({ pressed }) => [
                  styles.exportBtn,
                  pressed && styles.pressedMuted,
                  exporting !== null && styles.disabled,
                ]}
              >
                {exporting === 'json' ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <>
                    <FileJson size={16} color={colors.textPrimary} strokeWidth={1.75} />
                    <Text style={styles.exportBtnText}>Exportar JSON</Text>
                  </>
                )}
              </Pressable>
            </View>

            {exportFeedback && (
              <View
                style={[
                  styles.feedbackBox,
                  exportFeedback.type === 'success'
                    ? styles.feedbackSuccess
                    : styles.errorBox,
                ]}
              >
                <Text
                  style={[
                    styles.feedbackText,
                    exportFeedback.type === 'success'
                      ? { color: colors.positive }
                      : { color: colors.negative },
                  ]}
                >
                  {exportFeedback.text}
                </Text>
              </View>
            )}
          </View>

          {/* Armazenamento e Sincronização */}
          <StorageConfigCard />
        </View>
      </View>

      <CategoryModal
        visible={catModalVisible}
        editing={editingCategory}
        defaultType={catTab}
        onClose={() => {
          setCatModalVisible(false);
          setEditingCategory(null);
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
    paddingBottom: 32,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  grid: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'flex-start',
  },
  gridStack: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  colWide: {
    flex: 1.2,
    minWidth: 0,
  },
  colNarrow: {
    flex: 1,
    minWidth: 0,
  },
  sideColumn: {
    gap: 16,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 18,
    gap: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  cardDescription: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  primarySmallBtn: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  primarySmallText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  controlsRow: {
    gap: 10,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 3,
    gap: 3,
  },
  segItem: {
    flex: 1,
    height: 34,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segItemActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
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
  toggleChip: {
    alignSelf: 'flex-start',
    height: 28,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleChipActive: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.borderStrong,
  },
  toggleChipText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  toggleChipTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  catList: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  catRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  catIconWrap: {
    width: 32,
    height: 32,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  catColorDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
  },
  catName: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  archivedTag: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.sm,
  },
  catActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportButtons: {
    gap: 8,
  },
  exportBtn: {
    height: 42,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  exportBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  feedbackBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: 10,
  },
  feedbackSuccess: {
    borderColor: colors.positiveBorder,
    backgroundColor: colors.positiveBg,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '500',
  },
  errorBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    padding: 10,
  },
  errorText: {
    fontSize: 12,
    color: colors.negative,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
  disabled: {
    opacity: 0.55,
  },
});
