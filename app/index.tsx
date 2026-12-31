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
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Copy,
  HardDrive,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { PeriodFilter } from '@/components/PeriodFilter';
import { RepeatIncomeModal } from '@/components/RepeatIncomeModal';
import { BudgetSplitBar } from '@/components/charts/BudgetSplitBar';
import { CategoryDonutChart } from '@/components/charts/CategoryDonutChart';
import { MonthlyEvolutionChart } from '@/components/charts/MonthlyEvolutionChart';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import { formatBRL } from '@/utils/currency';
import { getMonthKeysBetween, isoToBrDate } from '@/utils/dates';
import { formatTransactionDisplayTitle } from '@/utils/installments';

export default function DashboardScreen() {
  const router = useRouter();
  const { isMobile, isDesktop } = useResponsive();
  const {
    dateRange,
    selectPreset,
    setCustomDateRange,
    shiftPeriod,
    resetToCurrentMonth,
    selectedMonth,
    isSingleMonth,
    periodSummary,
    categoryBreakdown,
    evolutionSeries,
    periodTransactions,
    transactions,
    fixedExpenses,
    categoriesMap,
    portfolioSummary,
    periodInvestmentSummary,
    storageBackend,
    loading,
    refreshing,
    error,
    refreshAll,
    openQuickEntry,
    loadDemoDataAction,
  } = useFinance();

  const [repeatModalVisible, setRepeatModalVisible] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const showLocalWelcome =
    !loading &&
    !bannerDismissed &&
    storageBackend !== 'supabase' &&
    transactions.length === 0 &&
    fixedExpenses.length === 0;

  const handleLoadDemo = async () => {
    setLoadingDemo(true);
    try {
      await loadDemoDataAction();
    } finally {
      setLoadingDemo(false);
    }
  };

  const recentTransactions = useMemo(
    () => periodTransactions.slice(0, 5),
    [periodTransactions]
  );

  const periodMonthCount = useMemo(
    () => getMonthKeysBetween(dateRange.startDate, dateRange.endDate).length,
    [dateRange.startDate, dateRange.endDate]
  );

  const spansMultipleYears =
    dateRange.startDate.slice(0, 4) !== dateRange.endDate.slice(0, 4);

  const evolutionTitle =
    periodMonthCount <= 1
      ? 'Evolução mensal (6 meses)'
      : periodMonthCount > 12
        ? 'Evolução mensal (últimos 12 meses)'
        : `Evolução mensal (${evolutionSeries.length} meses)`;

  const balanceColor =
    periodSummary.balance > 0
      ? colors.positive
      : periodSummary.balance < 0
        ? colors.negative
        : colors.textPrimary;

  const freeBalanceAfterInvestments =
    Math.round((periodSummary.balance - periodInvestmentSummary.netInvested) * 100) / 100;
  const showInvestmentStrip =
    portfolioSummary.activeCount > 0 || periodInvestmentSummary.movementCount > 0;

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
        <View style={styles.headerTitleBlock}>
          <Text style={styles.pageTitle}>Resumo</Text>
          <PeriodFilter
            dateRange={dateRange}
            onShift={shiftPeriod}
            onSelectPreset={selectPreset}
            onSelectCustomRange={setCustomDateRange}
            onResetCurrentMonth={resetToCurrentMonth}
            compact={isMobile}
          />
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={() => setRepeatModalVisible(true)}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedMuted]}
          >
            <Copy size={14} color={colors.textPrimary} strokeWidth={1.75} />
            <Text style={styles.secondaryBtnText}>Repetir receitas</Text>
          </Pressable>

          <Pressable
            onPress={() => openQuickEntry({ initialMode: 'income' })}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedMuted]}
          >
            <Plus size={14} color={colors.textPrimary} strokeWidth={2} />
            <Text style={styles.secondaryBtnText}>Receita</Text>
          </Pressable>
        </View>
      </View>

      {/* Banner discreto de Modo Local quando ainda não há dados */}
      {showLocalWelcome && (
        <View style={styles.localBanner}>
          <View style={styles.localBannerTop}>
            <View style={styles.localBannerTitleRow}>
              <HardDrive size={15} color={colors.textPrimary} strokeWidth={1.75} />
              <Text style={styles.localBannerTitle}>Modo local ativo</Text>
            </View>
            <Pressable
              accessibilityLabel="Fechar aviso"
              hitSlop={8}
              onPress={() => setBannerDismissed(true)}
            >
              <X size={16} color={colors.textMuted} strokeWidth={1.75} />
            </Pressable>
          </View>
          <Text style={styles.localBannerText}>
            {storageBackend === 'local-server'
              ? 'Seus dados ficam salvos localmente em data/financeiro.json neste computador, sem precisar de conta ou Supabase.'
              : 'Seus dados ficam salvos apenas neste dispositivo, sem precisar configurar o Supabase.'}
          </Text>
          <View style={styles.localBannerActions}>
            <Pressable
              disabled={loadingDemo}
              onPress={() => void handleLoadDemo()}
              style={({ pressed }) => [styles.demoBtn, pressed && styles.pressedDark]}
            >
              {loadingDemo ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Sparkles size={14} color="#FFFFFF" strokeWidth={1.75} />
                  <Text style={styles.demoBtnText}>Carregar dados de exemplo</Text>
                </>
              )}
            </Pressable>
            <Pressable
              onPress={() => router.push('/ajustes')}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedMuted]}
            >
              <Text style={styles.secondaryBtnText}>Configurar armazenamento</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Erro */}
      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{error}</Text>
          <Pressable
            onPress={() => void refreshAll()}
            style={({ pressed }) => [styles.retryInlineBtn, pressed && styles.pressedMuted]}
          >
            <RefreshCw size={13} color={colors.negative} strokeWidth={1.75} />
            <Text style={styles.retryInlineText}>Tentar novamente</Text>
          </Pressable>
        </View>
      )}

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={colors.textPrimary} />
          <Text style={styles.loadingText}>Carregando resumo do período...</Text>
        </View>
      ) : (
        <>
          {/* Grid de 3 KPI Cards */}
          <View style={[styles.kpiGrid, isMobile && styles.kpiGridMobile]}>
            {/* Receitas */}
            <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile]}>
              <Text
                style={[styles.kpiLabel, isMobile && styles.kpiLabelMobile]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                Receitas
              </Text>
              <Text
                style={[
                  styles.kpiValue,
                  isMobile && styles.kpiValueMobile,
                  tabularNumsStyle,
                  periodSummary.totalIncome > 0 && { color: colors.positive },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatBRL(periodSummary.totalIncome)}
              </Text>
            </View>

            {/* Gastos Totais */}
            <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile]}>
              <Text
                style={[styles.kpiLabel, isMobile && styles.kpiLabelMobile]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                Gastos Totais
              </Text>
              <Text
                style={[
                  styles.kpiValue,
                  isMobile && styles.kpiValueMobile,
                  tabularNumsStyle,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatBRL(periodSummary.totalExpenses)}
              </Text>
            </View>

            {/* Saldo */}
            <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile]}>
              <Text
                style={[styles.kpiLabel, isMobile && styles.kpiLabelMobile]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {isSingleMonth ? 'Saldo Mensal' : 'Saldo do Período'}
              </Text>
              <Text
                style={[
                  styles.kpiValue,
                  isMobile && styles.kpiValueMobile,
                  tabularNumsStyle,
                  { color: balanceColor },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatBRL(periodSummary.balance)}
              </Text>
            </View>
          </View>

          {/* Resumo separado de Investimentos (não contabilizado como gasto) */}
          {showInvestmentStrip && (
            <View style={styles.investmentCard}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>Investimentos no período</Text>
                <Pressable
                  onPress={() => router.replace('/investimentos')}
                  style={({ pressed }) => [styles.cardLinkBtn, pressed && styles.pressedMuted]}
                >
                  <Text style={styles.cardLinkText}>Ver carteira</Text>
                  <ArrowRight size={13} color={colors.textSecondary} strokeWidth={1.75} />
                </Pressable>
              </View>

              <View style={[styles.investmentMetricsRow, isMobile && styles.investmentMetricsMobile]}>
                <View style={styles.investmentMetric}>
                  <Text style={styles.investmentMetricLabel}>Investido líquido</Text>
                  <Text
                    style={[
                      styles.investmentMetricValue,
                      tabularNumsStyle,
                      periodInvestmentSummary.netInvested > 0 && { color: colors.investment },
                    ]}
                    numberOfLines={1}
                  >
                    {formatBRL(periodInvestmentSummary.netInvested)}
                  </Text>
                  {periodInvestmentSummary.redemptions > 0 && (
                    <Text style={[styles.investmentMetricSub, tabularNumsStyle]}>
                      {formatBRL(periodInvestmentSummary.contributions)} aport. / {formatBRL(periodInvestmentSummary.redemptions)} resg.
                    </Text>
                  )}
                </View>

                <View style={styles.investmentMetric}>
                  <Text style={styles.investmentMetricLabel}>Saldo livre após aportes</Text>
                  <Text
                    style={[
                      styles.investmentMetricValue,
                      tabularNumsStyle,
                      freeBalanceAfterInvestments > 0 && { color: colors.positive },
                      freeBalanceAfterInvestments < 0 && { color: colors.negative },
                    ]}
                    numberOfLines={1}
                  >
                    {formatBRL(freeBalanceAfterInvestments)}
                  </Text>
                </View>

                <View style={styles.investmentMetric}>
                  <Text style={styles.investmentMetricLabel}>Patrimônio total</Text>
                  <Text style={[styles.investmentMetricValue, tabularNumsStyle]} numberOfLines={1}>
                    {formatBRL(portfolioSummary.totalBalance)}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* Grid 2 colunas: Fixos vs Variáveis + Evolução mensal */}
          <View style={[styles.twoColGrid, isMobile && styles.columnStack]}>
            <View style={[styles.card, !isMobile && styles.cardHalf]}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>Fixos vs. Eventuais e Parcelados</Text>
                <Pressable
                  onPress={() => router.replace('/fixos')}
                  style={({ pressed }) => [styles.cardLinkBtn, pressed && styles.pressedMuted]}
                >
                  <Text style={styles.cardLinkText}>Ver fixos</Text>
                  <ArrowRight size={13} color={colors.textSecondary} strokeWidth={1.75} />
                </Pressable>
              </View>

              <BudgetSplitBar
                fixedTotal={periodSummary.fixedExpensesTotal}
                installmentTotal={periodSummary.installmentExpenses}
                eventualTotal={periodSummary.eventualExpenses}
                incomeTotal={periodSummary.totalIncome}
              />

              {periodSummary.fixedTotalCount > 0 && (
                <View style={styles.fixedQuickStatus}>
                  <Text style={[styles.fixedQuickText, tabularNumsStyle]}>
                    {periodSummary.fixedPaidCount} de {periodSummary.fixedTotalCount} fixos
                    pagos
                  </Text>
                  <Text style={[styles.fixedQuickPending, tabularNumsStyle]}>
                    {periodSummary.fixedPendingTotal > 0
                      ? `Pendente ${formatBRL(periodSummary.fixedPendingTotal)}`
                      : 'Tudo pago'}
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.card, !isMobile && styles.cardHalf]}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>{evolutionTitle}</Text>
              </View>
              <MonthlyEvolutionChart
                points={evolutionSeries}
                selectedMonthKey={selectedMonth}
              />
            </View>
          </View>

          {/* Consumo por categoria */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Consumo por categoria</Text>
              <Text style={styles.cardMeta}>Fixos + eventuais + parcelados</Text>
            </View>
            <CategoryDonutChart
              items={categoryBreakdown}
              total={periodSummary.totalExpenses}
            />
          </View>

          {/* Últimos lançamentos */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Últimos lançamentos</Text>
              <Pressable
                onPress={() => router.replace('/extrato')}
                style={({ pressed }) => [styles.cardLinkBtn, pressed && styles.pressedMuted]}
              >
                <Text style={styles.cardLinkText}>Ver extrato completo</Text>
                <ArrowRight size={13} color={colors.textSecondary} strokeWidth={1.75} />
              </Pressable>
            </View>

            {recentTransactions.length === 0 ? (
              <View style={styles.emptyRecent}>
                <Text style={styles.emptyRecentText}>
                  Nenhum lançamento eventual, parcelado ou receita neste período.
                </Text>
                <Pressable
                  onPress={() => openQuickEntry({ initialMode: 'eventual' })}
                  style={({ pressed }) => [styles.emptyCta, pressed && styles.pressedDark]}
                >
                  <Plus size={15} color="#FFFFFF" strokeWidth={2} />
                  <Text style={styles.emptyCtaText}>Registrar primeiro gasto</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.recentList}>
                {recentTransactions.map((tx, idx) => {
                  const cat = categoriesMap.get(tx.category_id);
                  const isIncome = tx.type === 'income';
                  return (
                    <Pressable
                      key={tx.id}
                      onPress={() => openQuickEntry({ editingTransaction: tx })}
                      style={({ pressed }) => [
                        styles.recentRow,
                        idx > 0 && styles.recentRowBorder,
                        pressed && styles.pressedSubtle,
                      ]}
                    >
                      <View style={styles.recentIconWrap}>
                        <CategoryIcon
                          name={cat?.icon}
                          size={16}
                          color={colors.textSecondary}
                        />
                      </View>
                      <View style={styles.recentBody}>
                        <Text style={styles.recentTitle} numberOfLines={1}>
                          {formatTransactionDisplayTitle(tx)}
                        </Text>
                        <Text style={styles.recentMeta} numberOfLines={1}>
                          {cat?.name ?? 'Sem categoria'} ·{' '}
                          {spansMultipleYears
                            ? isoToBrDate(tx.date)
                            : isoToBrDate(tx.date).slice(0, 5)}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.recentAmount,
                          tabularNumsStyle,
                          isIncome && { color: colors.positive },
                        ]}
                      >
                        {isIncome ? '+' : '−'} {formatBRL(tx.amount)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </>
      )}

      <RepeatIncomeModal
        visible={repeatModalVisible}
        onClose={() => setRepeatModalVisible(false)}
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
  headerTitleBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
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
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  errorBanner: {
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    borderRadius: radii.lg,
    padding: 12,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  errorBannerText: {
    fontSize: 13,
    color: colors.negative,
    flex: 1,
  },
  retryInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.surface,
  },
  retryInlineText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.negative,
  },
  loadingBox: {
    paddingVertical: 60,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  kpiGridMobile: {
    gap: 8,
  },
  kpiCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 18,
    gap: 6,
  },
  kpiCardMobile: {
    paddingHorizontal: 10,
    paddingVertical: 12,
    gap: 4,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  kpiLabelMobile: {
    fontSize: 10,
    letterSpacing: 0.2,
  },
  kpiValue: {
    fontSize: 26,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  kpiValueMobile: {
    fontSize: 15,
    letterSpacing: -0.3,
  },
  investmentCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 12,
  },
  investmentMetricsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  investmentMetricsMobile: {
    flexDirection: 'column',
    gap: 10,
  },
  investmentMetric: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  investmentMetricLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  investmentMetricValue: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  investmentMetricSub: {
    fontSize: 11,
    color: colors.textMuted,
  },
  twoColGrid: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'stretch',
  },
  columnStack: {
    flexDirection: 'column',
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 18,
    gap: 14,
  },
  cardHalf: {
    flex: 1,
    minWidth: 0,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  cardMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  cardLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: radii.sm,
  },
  cardLinkText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  fixedQuickStatus: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  fixedQuickText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  fixedQuickPending: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptyRecent: {
    paddingVertical: 20,
    alignItems: 'center',
    gap: 12,
  },
  emptyRecentText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  emptyCta: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emptyCtaText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  recentList: {
    gap: 0,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: radii.sm,
  },
  recentRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  recentIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentBody: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  recentTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  recentMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  recentAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedSubtle: {
    backgroundColor: colors.surfaceSubtle,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
  localBanner: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 16,
    gap: 10,
  },
  localBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  localBannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  localBannerTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  localBannerText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  localBannerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  demoBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  demoBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
