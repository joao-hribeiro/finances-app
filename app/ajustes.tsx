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
  Cloud,
  Download,
  FileJson,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { CategoryModal } from '@/components/CategoryModal';
import { ConfirmModal } from '@/components/ConfirmModal';
import { PluggySyncCard } from '@/components/PluggySyncCard';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import { supabaseUrlDisplay } from '@/lib/supabase';
import {
  fetchAllDataForExport,
  setCategoryArchived,
} from '@/services/financeService';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type { Category, ExportScope, TransactionType } from '@/types/finance';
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
    transactions,
    fixedExpenses,
    fixedPayments,
    storageBackend,
    localApiUrl,
    realtimeStatus,
    lastSyncedAt,
    refreshing,
    refreshAll,
    loadDemoDataAction,
    resetLocalDataAction,
    openSupabaseGuide,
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

  const [localActionBusy, setLocalActionBusy] = useState(false);
  const [confirmDemoVisible, setConfirmDemoVisible] = useState(false);
  const [confirmResetVisible, setConfirmResetVisible] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const hasExistingData = transactions.length > 0 || fixedExpenses.length > 0;

  const runLoadDemo = async () => {
    setLocalActionBusy(true);
    setLocalFeedback(null);
    try {
      await loadDemoDataAction();
      setConfirmDemoVisible(false);
      setLocalFeedback({
        type: 'success',
        text: 'Dados de exemplo carregados para os últimos 6 meses.',
      });
    } catch (err) {
      setLocalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar dados de exemplo.',
      });
    } finally {
      setLocalActionBusy(false);
    }
  };

  const runResetLocal = async () => {
    setLocalActionBusy(true);
    setLocalFeedback(null);
    try {
      await resetLocalDataAction();
      setConfirmResetVisible(false);
      setLocalFeedback({
        type: 'success',
        text: 'Dados locais limpos e categorias padrão restauradas.',
      });
    } catch (err) {
      setLocalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao limpar dados locais.',
      });
    } finally {
      setLocalActionBusy(false);
    }
  };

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
            filename: `financeiro-${suffix}.csv`,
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
            filename: `financeiro-${suffix}.json`,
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
            filename: `financeiro-${suffix}.csv`,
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
          });
          const result = await exportFile({
            filename: `financeiro-${suffix}.json`,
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

  const statusColor =
    storageBackend === 'supabase'
      ? realtimeStatus === 'connected'
        ? colors.positive
        : realtimeStatus === 'connecting'
          ? colors.textMuted
          : colors.negative
      : storageBackend === 'local-server'
        ? realtimeStatus === 'connected'
          ? colors.positive
          : '#64748B'
        : '#64748B';

  const statusLabel =
    storageBackend === 'supabase'
      ? realtimeStatus === 'connected'
        ? 'Conectado em tempo real'
        : realtimeStatus === 'connecting'
          ? 'Conectando...'
          : 'Desconectado (verifique a conexão)'
      : storageBackend === 'local-server'
        ? realtimeStatus === 'connected'
          ? 'Servidor local conectado (tempo real)'
          : 'Servidor local ativo'
        : 'Armazenamento local neste dispositivo';

  const backendTitle =
    storageBackend === 'supabase'
      ? 'Supabase (nuvem)'
      : storageBackend === 'local-server'
        ? 'Servidor local (data/financeiro.json)'
        : 'Dispositivo local (AsyncStorage)';

  const backendOrigin =
    storageBackend === 'supabase'
      ? supabaseUrlDisplay || 'Não configurado'
      : storageBackend === 'local-server'
        ? localApiUrl || 'localhost'
        : 'Navegador / Expo Go';

  const lastSyncFormatted = lastSyncedAt
    ? `${String(lastSyncedAt.getHours()).padStart(2, '0')}:${String(
        lastSyncedAt.getMinutes()
      ).padStart(2, '0')}:${String(lastSyncedAt.getSeconds()).padStart(2, '0')}`
    : '—';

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
              {visibleCategories.map((cat, idx) => (
                <View
                  key={cat.id}
                  style={[styles.catRow, idx > 0 && styles.catRowBorder]}
                >
                  <View style={styles.catIconWrap}>
                    <CategoryIcon
                      name={cat.icon}
                      size={16}
                      color={cat.is_archived ? colors.textMuted : colors.textPrimary}
                    />
                  </View>
                  <View style={styles.catBody}>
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
              ))}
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
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Armazenamento e sincronização</Text>

            <View style={styles.syncStatusRow}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <Text style={styles.syncStatusText}>{statusLabel}</Text>
            </View>

            <View style={styles.infoList}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Modo</Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {backendTitle}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Origem</Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {backendOrigin}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Última atualização</Text>
                <Text style={[styles.infoValue, tabularNumsStyle]}>
                  {lastSyncFormatted}
                </Text>
              </View>
            </View>

            <Pressable
              disabled={refreshing}
              onPress={() => void refreshAll()}
              style={({ pressed }) => [
                styles.exportBtn,
                pressed && styles.pressedMuted,
                refreshing && styles.disabled,
              ]}
            >
              {refreshing ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <>
                  <RefreshCw size={15} color={colors.textPrimary} strokeWidth={1.75} />
                  <Text style={styles.exportBtnText}>Atualizar dados agora</Text>
                </>
              )}
            </Pressable>

            {storageBackend !== 'supabase' && (
              <View style={styles.localActionsGroup}>
                <Pressable
                  disabled={localActionBusy}
                  onPress={() => {
                    if (hasExistingData) setConfirmDemoVisible(true);
                    else void runLoadDemo();
                  }}
                  style={({ pressed }) => [
                    styles.exportBtn,
                    pressed && styles.pressedMuted,
                    localActionBusy && styles.disabled,
                  ]}
                >
                  <Sparkles size={15} color={colors.textPrimary} strokeWidth={1.75} />
                  <Text style={styles.exportBtnText}>Carregar dados de exemplo</Text>
                </Pressable>

                <Pressable
                  disabled={localActionBusy}
                  onPress={() => setConfirmResetVisible(true)}
                  style={({ pressed }) => [
                    styles.exportBtn,
                    pressed && styles.pressedMuted,
                    localActionBusy && styles.disabled,
                  ]}
                >
                  <Trash2 size={15} color={colors.negative} strokeWidth={1.75} />
                  <Text style={[styles.exportBtnText, { color: colors.negative }]}>
                    Limpar dados locais
                  </Text>
                </Pressable>

                <Pressable
                  onPress={openSupabaseGuide}
                  style={({ pressed }) => [
                    styles.exportBtn,
                    pressed && styles.pressedMuted,
                  ]}
                >
                  <Cloud size={15} color={colors.textSecondary} strokeWidth={1.75} />
                  <Text style={[styles.exportBtnText, { color: colors.textSecondary }]}>
                    Ver instruções do Supabase (.env)
                  </Text>
                </Pressable>
              </View>
            )}

            {localFeedback && (
              <View
                style={[
                  styles.feedbackBox,
                  localFeedback.type === 'success'
                    ? styles.feedbackSuccess
                    : styles.errorBox,
                ]}
              >
                <Text
                  style={[
                    styles.feedbackText,
                    localFeedback.type === 'success'
                      ? { color: colors.positive }
                      : { color: colors.negative },
                  ]}
                >
                  {localFeedback.text}
                </Text>
              </View>
            )}
          </View>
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

      <ConfirmModal
        visible={confirmDemoVisible}
        title="Substituir por dados de exemplo?"
        message="Os lançamentos e gastos fixos locais atuais serão substituídos por um conjunto de demonstração dos últimos 6 meses."
        loading={localActionBusy}
        onClose={() => {
          if (!localActionBusy) setConfirmDemoVisible(false);
        }}
        actions={[
          {
            label: 'Carregar dados de exemplo',
            variant: 'primary',
            onPress: runLoadDemo,
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setConfirmDemoVisible(false),
          },
        ]}
      />

      <ConfirmModal
        visible={confirmResetVisible}
        title="Limpar todos os dados locais?"
        message="Todos os lançamentos, gastos fixos e pagamentos salvos localmente serão removidos e apenas as categorias padrão serão restauradas."
        loading={localActionBusy}
        onClose={() => {
          if (!localActionBusy) setConfirmResetVisible(false);
        }}
        actions={[
          {
            label: 'Limpar dados locais',
            variant: 'destructive',
            onPress: runResetLocal,
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setConfirmResetVisible(false),
          },
        ]}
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
  localActionsGroup: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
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
  syncStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
  },
  syncStatusText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  infoList: {
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  infoValue: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
    flexShrink: 1,
    textAlign: 'right',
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
