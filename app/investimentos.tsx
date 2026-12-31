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
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { ConfirmModal } from '@/components/ConfirmModal';
import { InvestmentModal } from '@/components/InvestmentModal';
import { InvestmentMovementModal } from '@/components/InvestmentMovementModal';
import { PeriodFilter } from '@/components/PeriodFilter';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import {
  deleteInvestmentMovement,
  updateInvestment,
} from '@/services/financeService';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type {
  Investment,
  InvestmentMovement,
  InvestmentMovementType,
} from '@/types/finance';
import { hexWithAlpha } from '@/utils/categoryColors';
import { formatBRL } from '@/utils/currency';
import { isoToBrDate } from '@/utils/dates';
import { getInvestmentCategoryMeta } from '@/utils/investments';

function formatSignedPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'sem aportes';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1).replace('.', ',')}%`;
}

export default function InvestimentosScreen() {
  const { isMobile, isDesktop } = useResponsive();
  const {
    dateRange,
    selectPreset,
    setCustomDateRange,
    shiftPeriod,
    resetToCurrentMonth,
    investmentsMap,
    investmentPositions,
    portfolioSummary,
    investmentAllocation,
    periodInvestmentMovements,
    periodInvestmentSummary,
    loading,
    refreshing,
    error,
    refreshAll,
  } = useFinance();

  const [assetModalVisible, setAssetModalVisible] = useState(false);
  const [editingAsset, setEditingAsset] = useState<Investment | null>(null);
  const [balanceOnlyMode, setBalanceOnlyMode] = useState(false);

  const [movementModalVisible, setMovementModalVisible] = useState(false);
  const [editingMovement, setEditingMovement] = useState<InvestmentMovement | null>(null);
  const [initialMovementAssetId, setInitialMovementAssetId] = useState<string | null>(null);
  const [initialMovementType, setInitialMovementType] =
    useState<InvestmentMovementType>('contribution');

  const [deleteTarget, setDeleteTarget] = useState<InvestmentMovement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const activePositions = useMemo(
    () => investmentPositions.filter((p) => !p.investment.is_archived),
    [investmentPositions]
  );

  const archivedPositions = useMemo(
    () => investmentPositions.filter((p) => p.investment.is_archived),
    [investmentPositions]
  );

  const spansMultipleYears =
    dateRange.startDate.slice(0, 4) !== dateRange.endDate.slice(0, 4);

  const openNewAsset = () => {
    setEditingAsset(null);
    setBalanceOnlyMode(false);
    setAssetModalVisible(true);
  };

  const openEditAsset = (inv: Investment) => {
    setEditingAsset(inv);
    setBalanceOnlyMode(false);
    setAssetModalVisible(true);
  };

  const openUpdateBalance = (inv: Investment) => {
    setEditingAsset(inv);
    setBalanceOnlyMode(true);
    setAssetModalVisible(true);
  };

  const openNewMovement = (
    movementType: InvestmentMovementType,
    investmentId?: string
  ) => {
    setEditingMovement(null);
    setInitialMovementType(movementType);
    setInitialMovementAssetId(investmentId ?? null);
    setMovementModalVisible(true);
  };

  const openEditMovement = (mov: InvestmentMovement) => {
    setEditingMovement(mov);
    setInitialMovementType(mov.type);
    setInitialMovementAssetId(mov.investment_id);
    setMovementModalVisible(true);
  };

  const handleReactivateAsset = async (inv: Investment) => {
    setActionError(null);
    try {
      await updateInvestment(inv.id, { is_archived: false });
      await refreshAll({ silent: true });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Não foi possível reativar o ativo.'
      );
    }
  };

  const handleDeleteMovement = async (revertBalance: boolean) => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteInvestmentMovement(deleteTarget.id, { revertBalance });
      await refreshAll({ silent: true });
      setDeleteTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Não foi possível excluir a movimentação.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const returnColor =
    portfolioSummary.totalReturn > 0
      ? colors.positive
      : portfolioSummary.totalReturn < 0
        ? colors.negative
        : colors.textPrimary;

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
          <Text style={styles.pageTitle}>Investimentos</Text>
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
          {activePositions.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => openNewMovement('contribution')}
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && styles.pressedMuted,
              ]}
            >
              <ArrowUpRight size={14} color={colors.investment} strokeWidth={2} />
              <Text style={styles.secondaryBtnText} numberOfLines={1}>
                Aportar
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={openNewAsset}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressedDark]}
          >
            <Plus size={14} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.primaryBtnText} numberOfLines={1}>
              Novo ativo
            </Text>
          </Pressable>
        </View>
      </View>

      {(error || actionError) && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{actionError ?? error}</Text>
          {error && (
            <Pressable
              onPress={() => void refreshAll()}
              style={({ pressed }) => [
                styles.retryInlineBtn,
                pressed && styles.pressedMuted,
              ]}
            >
              <RefreshCw size={13} color={colors.negative} strokeWidth={1.75} />
              <Text style={styles.retryInlineText}>Tentar novamente</Text>
            </Pressable>
          )}
        </View>
      )}

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={colors.textPrimary} />
          <Text style={styles.loadingText}>Carregando carteira...</Text>
        </View>
      ) : (
        <>
          {/* Bloco assimétrico de patrimônio */}
          <View style={[styles.heroCard, isMobile && styles.heroCardMobile]}>
            <View style={[styles.heroTopRow, isMobile && styles.columnStack]}>
              <View style={styles.heroPrimary}>
                <Text style={styles.heroLabel}>Patrimônio total</Text>
                <Text
                  style={[
                    styles.heroValue,
                    isMobile && styles.heroValueMobile,
                    tabularNumsStyle,
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatBRL(portfolioSummary.totalBalance)}
                </Text>
                <Text style={styles.heroHint}>
                  Aplicações não entram como gasto no Resumo nem nas categorias de consumo.
                </Text>
              </View>

              <View style={[styles.heroMetricsGrid, isMobile && styles.heroMetricsGridMobile]}>
                <View style={styles.heroMetricItem}>
                  <Text style={styles.metricLabel}>Total aplicado</Text>
                  <Text style={[styles.metricValue, tabularNumsStyle]} numberOfLines={1}>
                    {formatBRL(portfolioSummary.totalNetInvested)}
                  </Text>
                </View>

                <View style={styles.heroMetricItem}>
                  <Text style={styles.metricLabel}>Rendimento</Text>
                  <Text
                    style={[
                      styles.metricValue,
                      tabularNumsStyle,
                      { color: returnColor },
                    ]}
                    numberOfLines={1}
                  >
                    {formatBRL(portfolioSummary.totalReturn, { showSign: true })}
                  </Text>
                  <Text style={[styles.metricSub, tabularNumsStyle, { color: returnColor }]}>
                    {formatSignedPct(portfolioSummary.totalReturnPct)}
                  </Text>
                </View>
              </View>
            </View>

            {/* Faixa de movimentações do período */}
            <View style={styles.periodStrip}>
              <View style={styles.periodStripItem}>
                <Text style={styles.periodStripLabel}>Aportes no período</Text>
                <Text style={[styles.periodStripValue, tabularNumsStyle, { color: colors.investment }]}>
                  {formatBRL(periodInvestmentSummary.contributions)}
                </Text>
              </View>
              <View style={styles.periodDivider} />
              <View style={styles.periodStripItem}>
                <Text style={styles.periodStripLabel}>Resgates no período</Text>
                <Text style={[styles.periodStripValue, tabularNumsStyle]}>
                  {formatBRL(periodInvestmentSummary.redemptions)}
                </Text>
              </View>
              <View style={styles.periodDivider} />
              <View style={styles.periodStripItem}>
                <Text style={styles.periodStripLabel}>Aplicado líquido</Text>
                <Text style={[styles.periodStripValue, tabularNumsStyle]}>
                  {formatBRL(periodInvestmentSummary.netInvested, { showSign: true })}
                </Text>
              </View>
            </View>
          </View>

          {/* Alocação por classe */}
          {investmentAllocation.length > 0 && (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>Alocação por classe</Text>
                <Text style={[styles.cardMeta, tabularNumsStyle]}>
                  {portfolioSummary.activeCount}{' '}
                  {portfolioSummary.activeCount === 1 ? 'ativo' : 'ativos'}
                </Text>
              </View>

              <View style={styles.allocationBar}>
                {investmentAllocation.map((item) => (
                  <View
                    key={item.category}
                    style={[
                      styles.allocationSegment,
                      {
                        flex: Math.max(item.percentage, 1),
                        backgroundColor: item.color,
                      },
                    ]}
                  />
                ))}
              </View>

              <View style={styles.allocationLegend}>
                {investmentAllocation.map((item) => (
                  <View key={item.category} style={styles.legendRow}>
                    <View style={styles.legendLeft}>
                      <View
                        style={[
                          styles.legendSwatch,
                          { backgroundColor: item.color },
                        ]}
                      />
                      <Text style={styles.legendLabel}>{item.label}</Text>
                    </View>
                    <View style={styles.legendRight}>
                      <Text style={[styles.legendAmount, tabularNumsStyle]}>
                        {formatBRL(item.balance)}
                      </Text>
                      <Text style={[styles.legendPct, tabularNumsStyle]}>
                        {item.percentage.toFixed(1).replace('.', ',')}%
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Lista de Ativos */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Meus ativos</Text>
              {activePositions.length > 0 && (
                <Text style={[styles.cardMeta, tabularNumsStyle]}>
                  {activePositions.length} ativos
                </Text>
              )}
            </View>

            {activePositions.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Sua carteira está vazia</Text>
                <Text style={styles.emptyText}>
                  Cadastre caixinhas, CDBs, Tesouro Direto, FIIs ou ações para acompanhar patrimônio e aportes sem distorcer seus gastos.
                </Text>
                <Pressable
                  onPress={openNewAsset}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressedDark]}
                >
                  <Plus size={15} color="#FFFFFF" strokeWidth={2.2} />
                  <Text style={styles.primaryBtnText} numberOfLines={1}>
                    Cadastrar ativo
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.assetsGrid}>
                {activePositions.map((pos) => {
                  const inv = pos.investment;
                  const meta = getInvestmentCategoryMeta(inv.category);
                  const itemReturnColor =
                    pos.returnAmount > 0
                      ? colors.positive
                      : pos.returnAmount < 0
                        ? colors.negative
                        : colors.textSecondary;
                  return (
                    <View
                      key={inv.id}
                      style={[
                        styles.assetCard,
                        isDesktop && styles.assetCardDesktop,
                      ]}
                    >
                      <View style={styles.assetHeader}>
                        <View
                          style={[
                            styles.assetIconWrap,
                            { backgroundColor: hexWithAlpha(meta.color, '16') },
                          ]}
                        >
                          <CategoryIcon
                            name={meta.icon}
                            size={17}
                            color={meta.color}
                            strokeWidth={1.85}
                          />
                        </View>
                        <View style={styles.assetTitleBody}>
                          <Text style={styles.assetName} numberOfLines={1}>
                            {inv.name}
                          </Text>
                          <Text style={styles.assetMeta} numberOfLines={1}>
                            {inv.institution ? `${meta.shortLabel} · ${inv.institution}` : meta.label}
                          </Text>
                        </View>
                        <Pressable
                          accessibilityLabel={`Editar ${inv.name}`}
                          hitSlop={6}
                          onPress={() => openEditAsset(inv)}
                          style={({ pressed }) => [
                            styles.iconBtn,
                            pressed && styles.pressedMuted,
                          ]}
                        >
                          <Pencil size={14} color={colors.textSecondary} strokeWidth={1.75} />
                        </Pressable>
                      </View>

                      <View style={styles.assetBalanceRow}>
                        <View>
                          <Text style={styles.assetSmallLabel}>Saldo atual</Text>
                          <Text style={[styles.assetBalance, tabularNumsStyle]}>
                            {formatBRL(pos.currentBalance)}
                          </Text>
                        </View>
                        <View style={styles.assetRightStats}>
                          <Text style={[styles.assetReturn, tabularNumsStyle, { color: itemReturnColor }]}>
                            {formatBRL(pos.returnAmount, { showSign: true })}
                          </Text>
                          <Text style={[styles.assetShare, tabularNumsStyle]}>
                            {pos.returnPct !== null
                              ? `${formatSignedPct(pos.returnPct)} · ${pos.portfolioSharePct.toFixed(0)}% da carteira`
                              : `${pos.portfolioSharePct.toFixed(0)}% da carteira`}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.assetAppliedLine}>
                        <Text style={[styles.assetAppliedText, tabularNumsStyle]}>
                          Aplicado líquido: {formatBRL(pos.netInvested)}
                        </Text>
                      </View>

                      <View style={styles.assetActionsRow}>
                        <Pressable
                          onPress={() => openNewMovement('contribution', inv.id)}
                          style={({ pressed }) => [
                            styles.assetActionPrimary,
                            pressed && styles.pressedInvestment,
                          ]}
                        >
                          <ArrowUpRight size={13} color={colors.investment} strokeWidth={2.2} />
                          <Text style={styles.assetActionPrimaryText} numberOfLines={1}>
                            Aportar
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => openNewMovement('redemption', inv.id)}
                          style={({ pressed }) => [
                            styles.assetActionBtn,
                            pressed && styles.pressedMuted,
                          ]}
                        >
                          <ArrowDownLeft size={13} color={colors.textSecondary} strokeWidth={2} />
                          <Text style={styles.assetActionText} numberOfLines={1}>
                            Resgatar
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => openUpdateBalance(inv)}
                          style={({ pressed }) => [
                            styles.assetActionBtn,
                            pressed && styles.pressedMuted,
                          ]}
                        >
                          <Text style={styles.assetActionText} numberOfLines={1}>
                            Saldo
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Ativos arquivados */}
            {archivedPositions.length > 0 && (
              <View style={styles.archivedBlock}>
                <Pressable
                  onPress={() => setShowArchived((v) => !v)}
                  style={styles.archivedToggle}
                >
                  <Text style={styles.archivedToggleText}>
                    Arquivados ({archivedPositions.length})
                  </Text>
                  {showArchived ? (
                    <ChevronUp size={15} color={colors.textSecondary} />
                  ) : (
                    <ChevronDown size={15} color={colors.textSecondary} />
                  )}
                </Pressable>

                {showArchived && (
                  <View style={styles.card}>
                    {archivedPositions.map((pos, idx) => (
                      <View
                        key={pos.investment.id}
                        style={[styles.archivedRow, idx > 0 && styles.rowBorder]}
                      >
                        <View style={styles.archivedBody}>
                          <Text style={styles.archivedName} numberOfLines={1}>
                            {pos.investment.name}
                          </Text>
                          <Text style={[styles.archivedMeta, tabularNumsStyle]}>
                            Saldo {formatBRL(pos.currentBalance)}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => void handleReactivateAsset(pos.investment)}
                          style={({ pressed }) => [
                            styles.assetActionBtn,
                            pressed && styles.pressedMuted,
                          ]}
                        >
                          <RotateCcw size={13} color={colors.textSecondary} />
                          <Text style={styles.assetActionText}>Reativar</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>

          {/* Movimentações do período */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Movimentações do período</Text>
              <Text style={[styles.cardMeta, tabularNumsStyle]}>
                {periodInvestmentMovements.length}{' '}
                {periodInvestmentMovements.length === 1 ? 'registro' : 'registros'}
              </Text>
            </View>

            {periodInvestmentMovements.length === 0 ? (
              <View style={styles.emptyMovements}>
                <Text style={styles.emptyText}>
                  Nenhum aporte ou resgate registrado neste período.
                </Text>
              </View>
            ) : (
              <View>
                {periodInvestmentMovements.map((mov, idx) => {
                  const inv = investmentsMap.get(mov.investment_id);
                  const meta = getInvestmentCategoryMeta(inv?.category);
                  const isContribution = mov.type === 'contribution';
                  return (
                    <View
                      key={mov.id}
                      style={[styles.movRow, idx > 0 && styles.rowBorder]}
                    >
                      <View
                        style={[
                          styles.movIconWrap,
                          {
                            backgroundColor: isContribution
                              ? colors.investmentBg
                              : colors.warningBg,
                          },
                        ]}
                      >
                        {isContribution ? (
                          <ArrowUpRight size={15} color={colors.investment} strokeWidth={2} />
                        ) : (
                          <ArrowDownLeft size={15} color={colors.warning} strokeWidth={2} />
                        )}
                      </View>

                      <View style={styles.movBody}>
                        <Text style={styles.movTitle} numberOfLines={1}>
                          {inv?.name ?? 'Ativo removido'}
                        </Text>
                        <View style={styles.movMetaRow}>
                          <View
                            style={[
                              styles.movTag,
                              isContribution
                                ? styles.movTagContribution
                                : styles.movTagRedemption,
                            ]}
                          >
                            <Text
                              style={[
                                styles.movTagText,
                                {
                                  color: isContribution
                                    ? colors.investment
                                    : colors.warning,
                                },
                              ]}
                            >
                              {isContribution ? 'Aporte' : 'Resgate'}
                            </Text>
                          </View>
                          <Text style={styles.movMetaText} numberOfLines={1}>
                            {meta.shortLabel} ·{' '}
                            {spansMultipleYears
                              ? isoToBrDate(mov.date)
                              : isoToBrDate(mov.date).slice(0, 5)}
                          </Text>
                        </View>
                        {mov.notes ? (
                          <Text style={styles.movNotes} numberOfLines={1}>
                            {mov.notes}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.movRight}>
                        <Text
                          style={[
                            styles.movAmount,
                            tabularNumsStyle,
                            {
                              color: isContribution
                                ? colors.investment
                                : colors.warning,
                            },
                          ]}
                        >
                          {formatBRL(mov.amount)}
                        </Text>
                        <View style={styles.movActions}>
                          <Pressable
                            accessibilityLabel="Editar movimentação"
                            hitSlop={6}
                            onPress={() => openEditMovement(mov)}
                            style={({ pressed }) => [
                              styles.iconBtn,
                              pressed && styles.pressedMuted,
                            ]}
                          >
                            <Pencil size={13} color={colors.textSecondary} strokeWidth={1.75} />
                          </Pressable>
                          <Pressable
                            accessibilityLabel="Excluir movimentação"
                            hitSlop={6}
                            onPress={() => {
                              setActionError(null);
                              setDeleteTarget(mov);
                            }}
                            style={({ pressed }) => [
                              styles.iconBtn,
                              pressed && styles.pressedMuted,
                            ]}
                          >
                            <Trash2 size={13} color={colors.textSecondary} strokeWidth={1.75} />
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </>
      )}

      <InvestmentModal
        visible={assetModalVisible}
        editingInvestment={editingAsset}
        balanceOnly={balanceOnlyMode}
        onClose={() => setAssetModalVisible(false)}
      />

      <InvestmentMovementModal
        visible={movementModalVisible}
        editingMovement={editingMovement}
        initialInvestmentId={initialMovementAssetId}
        initialType={initialMovementType}
        onClose={() => setMovementModalVisible(false)}
      />

      <ConfirmModal
        visible={Boolean(deleteTarget)}
        title="Excluir movimentação"
        message={
          deleteTarget
            ? `Deseja excluir este ${deleteTarget.type === 'contribution' ? 'aporte' : 'resgate'} de ${formatBRL(deleteTarget.amount)}? Você pode reverter o ajuste no saldo atual do ativo.`
            : ''
        }
        actions={[
          {
            label: 'Excluir e reverter saldo',
            variant: 'destructive',
            onPress: () => handleDeleteMovement(true),
          },
          {
            label: 'Excluir sem alterar saldo',
            variant: 'secondary',
            onPress: () => handleDeleteMovement(false),
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setDeleteTarget(null),
          },
        ]}
        loading={deleting}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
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
  },
  primaryBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryText,
  },
  secondaryBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.investmentBorder,
    backgroundColor: colors.investmentBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.investment,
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
  heroCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 22,
    gap: 18,
  },
  heroCardMobile: {
    padding: 16,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 20,
  },
  columnStack: {
    flexDirection: 'column',
    gap: 14,
  },
  heroPrimary: {
    flex: 1.4,
    gap: 4,
    minWidth: 0,
  },
  heroLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  heroValue: {
    fontSize: 36,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.9,
  },
  heroValueMobile: {
    fontSize: 28,
    letterSpacing: -0.6,
  },
  heroHint: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  heroMetricsGrid: {
    flex: 1,
    flexDirection: 'row',
    gap: 16,
    paddingLeft: 20,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  heroMetricsGridMobile: {
    paddingLeft: 0,
    paddingTop: 12,
    borderLeftWidth: 0,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    width: '100%',
  },
  heroMetricItem: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  metricValue: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  metricSub: {
    fontSize: 12,
    fontWeight: '600',
  },
  periodStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 14,
    gap: 12,
  },
  periodStripItem: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  periodStripLabel: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  periodStripValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  periodDivider: {
    width: 1,
    height: 28,
    backgroundColor: colors.border,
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
    gap: 10,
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
  allocationBar: {
    flexDirection: 'row',
    height: 10,
    borderRadius: radii.full,
    overflow: 'hidden',
    gap: 2,
  },
  allocationSegment: {
    height: '100%',
  },
  allocationLegend: {
    gap: 8,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendSwatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  legendRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  legendAmount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  legendPct: {
    fontSize: 12,
    color: colors.textSecondary,
    minWidth: 44,
    textAlign: 'right',
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingVertical: 32,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 420,
  },
  assetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  assetCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 16,
    gap: 12,
  },
  assetCardDesktop: {
    width: '48.8%',
  },
  assetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  assetIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetTitleBody: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  assetName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  assetMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  assetBalanceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  assetSmallLabel: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  assetBalance: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  assetRightStats: {
    alignItems: 'flex-end',
    gap: 2,
  },
  assetReturn: {
    fontSize: 13,
    fontWeight: '600',
  },
  assetShare: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  assetAppliedLine: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  assetAppliedText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  assetActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  assetActionPrimary: {
    flex: 1,
    height: 34,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.investmentBorder,
    backgroundColor: colors.investmentBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  assetActionPrimaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.investment,
  },
  assetActionBtn: {
    flex: 1,
    height: 34,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
  },
  assetActionText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  archivedBlock: {
    gap: 8,
    marginTop: 4,
  },
  archivedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  archivedToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  archivedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
  },
  archivedBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  archivedName: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  archivedMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  emptyMovements: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  movRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  movIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  movBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  movTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  movMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  movTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  movTagContribution: {
    backgroundColor: colors.investmentBg,
    borderColor: colors.investmentBorder,
  },
  movTagRedemption: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  movTagText: {
    fontSize: 10,
    fontWeight: '600',
  },
  movMetaText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  movNotes: {
    fontSize: 12,
    color: colors.textMuted,
  },
  movRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  movAmount: {
    fontSize: 14,
    fontWeight: '600',
  },
  movActions: {
    flexDirection: 'row',
    gap: 2,
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedInvestment: {
    backgroundColor: '#DBEAFE',
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
});
