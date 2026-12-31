import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import {
  clearSavedStorageCredentials,
  getStorageConfigSnapshot,
  resolveStorageBackend,
  saveStorageConfig,
  type SaveStorageConfigInput,
  type StorageConfigSnapshot,
} from '@/lib/storageMode';
import { getSupabaseClient } from '@/lib/supabase';
import {
  fetchCategories,
  fetchFixedExpenses,
  fetchInvestmentMovements,
  fetchInvestments,
  fetchWindowData,
  isSchemaMissingError,
  LOCAL_STORAGE_KEY,
  loadDemoData,
  resetLocalData,
  subscribeLocalDeviceChanges,
  upsertFixedExpensePayment,
} from '@/services/financeService';
import type {
  Category,
  CategoryBreakdownItem,
  DateRange,
  EntryMode,
  FixedExpense,
  FixedExpenseMonthItem,
  FixedExpensePayment,
  Investment,
  InvestmentAllocationItem,
  InvestmentMovement,
  InvestmentMovementType,
  InvestmentPositionItem,
  MonthlyEvolutionPoint,
  PeriodInvestmentSummary,
  PeriodPreset,
  PeriodSummary,
  PortfolioSummary,
  RealtimeStatus,
  StorageBackendType,
  Transaction,
} from '@/types/finance';
import {
  buildCategoriesMap,
  computeCategoryBreakdownForPeriod,
  computePeriodEvolution,
  computePeriodSummary,
  getFixedExpensesForPeriod,
} from '@/utils/calculations';
import {
  buildInvestmentsMap,
  computeInvestmentAllocation,
  computeInvestmentPositions,
  computePeriodInvestmentSummary,
  computePortfolioSummary,
} from '@/utils/investments';
import {
  buildDateRangeForPreset,
  detectPresetForRange,
  formatDateRangeLabel,
  getLastNMonthKeys,
  getMonthKeyFromIsoDate,
  getMonthKeysBetween,
  getMonthKeysBetweenMonths,
  isSingleFullMonth,
  shiftDateRange,
} from '@/utils/dates';

export interface QuickEntryOptions {
  initialMode?: EntryMode;
  editingTransaction?: Transaction | null;
  initialInvestmentId?: string;
  initialMovementType?: InvestmentMovementType;
}

interface FinanceContextValue {
  // Backend / modo de armazenamento
  storageBackend: StorageBackendType;
  localApiUrl: string | null;
  storageConfig: StorageConfigSnapshot;
  storageReady: boolean;
  updateStorageConfig: (input: SaveStorageConfigInput) => Promise<StorageConfigSnapshot>;
  resetStorageConfig: () => Promise<StorageConfigSnapshot>;

  // Período selecionado
  dateRange: DateRange;
  setDateRange: (range: DateRange) => void;
  selectPreset: (preset: Exclude<PeriodPreset, 'custom'>) => void;
  setCustomDateRange: (startDate: string, endDate: string) => void;
  shiftPeriod: (direction: -1 | 1) => void;
  resetToCurrentMonth: () => void;
  selectedMonth: string; // mês âncora (mês de endDate) para criação rápida, demo e destaque
  isSingleMonth: boolean;
  periodLabel: string;

  // Dados brutos
  categories: Category[];
  categoriesMap: Map<string, Category>;
  fixedExpenses: FixedExpense[];
  transactions: Transaction[];
  fixedPayments: FixedExpensePayment[];
  investments: Investment[];
  investmentsMap: Map<string, Investment>;
  investmentMovements: InvestmentMovement[];

  // Derivados do período selecionado
  periodTransactions: Transaction[];
  fixedPeriodItems: FixedExpenseMonthItem[];
  periodSummary: PeriodSummary;
  categoryBreakdown: CategoryBreakdownItem[];
  evolutionSeries: MonthlyEvolutionPoint[];
  periodInvestmentMovements: InvestmentMovement[];
  investmentPositions: InvestmentPositionItem[];
  portfolioSummary: PortfolioSummary;
  investmentAllocation: InvestmentAllocationItem[];
  periodInvestmentSummary: PeriodInvestmentSummary;

  // Estado de carregamento e conexão
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  schemaMissing: boolean;
  realtimeStatus: RealtimeStatus;
  lastSyncedAt: Date | null;
  refreshAll: (options?: { silent?: boolean }) => Promise<void>;

  // Ações otimistas de fixos
  toggleFixedPayment: (item: FixedExpenseMonthItem) => Promise<void>;
  updateFixedMonthAmount: (item: FixedExpenseMonthItem, newAmount: number) => Promise<void>;

  // Ações locais (demo e reset)
  loadDemoDataAction: () => Promise<void>;
  resetLocalDataAction: () => Promise<void>;

  // Modal de guia do Supabase
  supabaseGuideVisible: boolean;
  openSupabaseGuide: () => void;
  closeSupabaseGuide: () => void;

  // Última categoria usada por modo (para lançamento < 5s)
  lastUsedCategoryId: { expense: string | null; income: string | null };
  rememberCategory: (type: 'expense' | 'income', categoryId: string) => void;

  // Modal global de lançamento rápido
  quickEntryVisible: boolean;
  quickEntryInitialMode: EntryMode;
  quickEntryInitialInvestmentId: string | null;
  quickEntryInitialMovementType: InvestmentMovementType;
  editingTransaction: Transaction | null;
  openQuickEntry: (options?: QuickEntryOptions) => void;
  closeQuickEntry: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [storageConfig, setStorageConfig] = useState<StorageConfigSnapshot>(() =>
    getStorageConfigSnapshot()
  );
  const [storageVersion, setStorageVersion] = useState<number>(0);
  const [storageReady, setStorageReady] = useState<boolean>(false);

  const storageBackend = storageConfig.backend;
  const localApiUrl = storageConfig.apiBaseUrl;

  const [dateRange, setDateRange] = useState<DateRange>(() =>
    buildDateRangeForPreset('this_month')
  );
  const [categories, setCategories] = useState<Category[]>([]);
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fixedPayments, setFixedPayments] = useState<FixedExpensePayment[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [investmentMovements, setInvestmentMovements] = useState<InvestmentMovement[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const [supabaseGuideVisible, setSupabaseGuideVisible] = useState<boolean>(false);

  const [lastUsedCategoryId, setLastUsedCategoryId] = useState<{
    expense: string | null;
    income: string | null;
  }>({ expense: null, income: null });

  const [quickEntryVisible, setQuickEntryVisible] = useState<boolean>(false);
  const [quickEntryInitialMode, setQuickEntryInitialMode] = useState<EntryMode>('eventual');
  const [quickEntryInitialInvestmentId, setQuickEntryInitialInvestmentId] = useState<string | null>(
    null
  );
  const [quickEntryInitialMovementType, setQuickEntryInitialMovementType] =
    useState<InvestmentMovementType>('contribution');
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  const dateRangeRef = useRef(dateRange);
  dateRangeRef.current = dateRange;

  const selectedMonth = useMemo(
    () => getMonthKeyFromIsoDate(dateRange.endDate),
    [dateRange.endDate]
  );

  const selectedMonthRef = useRef(selectedMonth);
  selectedMonthRef.current = selectedMonth;

  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Detecta backend (configuração salva -> Servidor Local na web -> Dispositivo Local)
  useEffect(() => {
    let active = true;
    resolveStorageBackend().then((cfg) => {
      if (!active) return;
      setStorageConfig(cfg);
      setStorageReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const updateStorageConfig = useCallback(async (input: SaveStorageConfigInput) => {
    const next = await saveStorageConfig(input);
    hasLoadedOnceRef.current = false;
    setSchemaMissing(false);
    setError(null);
    setStorageConfig(next);
    setStorageVersion((v) => v + 1);
    return next;
  }, []);

  const resetStorageConfig = useCallback(async () => {
    const next = await clearSavedStorageCredentials();
    hasLoadedOnceRef.current = false;
    setSchemaMissing(false);
    setError(null);
    setStorageConfig(next);
    setStorageVersion((v) => v + 1);
    return next;
  }, []);

  const refreshAll = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!storageReady) return;

      const silent = Boolean(options?.silent);
      if (!silent) {
        if (hasLoadedOnceRef.current) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
      }

      const requestId = ++requestSeqRef.current;

      try {
        const currentRange = dateRangeRef.current;
        const periodMonths = getMonthKeysBetween(currentRange.startDate, currentRange.endDate);
        const evolutionMonths =
          periodMonths.length <= 1
            ? getLastNMonthKeys(getMonthKeyFromIsoDate(currentRange.endDate), 6)
            : periodMonths;

        const allCandidateMonths = [...periodMonths, ...evolutionMonths].sort();
        const minMonth = allCandidateMonths[0] ?? getMonthKeyFromIsoDate(currentRange.startDate);
        const maxMonth =
          allCandidateMonths[allCandidateMonths.length - 1] ??
          getMonthKeyFromIsoDate(currentRange.endDate);
        const monthKeys = getMonthKeysBetweenMonths(minMonth, maxMonth);

        const [cats, fixed, windowData, invs, invMovs] = await Promise.all([
          fetchCategories(),
          fetchFixedExpenses(),
          fetchWindowData(monthKeys),
          fetchInvestments(),
          fetchInvestmentMovements(),
        ]);

        if (requestId !== requestSeqRef.current) return;

        setCategories(cats);
        setFixedExpenses(fixed);
        setTransactions(windowData.transactions);
        setFixedPayments(windowData.fixedPayments);
        setInvestments(invs);
        setInvestmentMovements(invMovs);
        setSchemaMissing(false);
        setError(null);
        setLastSyncedAt(new Date());
        hasLoadedOnceRef.current = true;
      } catch (err) {
        if (requestId !== requestSeqRef.current) return;
        if (storageBackend === 'supabase' && isSchemaMissingError(err)) {
          setSchemaMissing(true);
          setError(null);
        } else {
          const message =
            err instanceof Error
              ? err.message
              : 'Não foi possível carregar os dados.';
          setError(message);
        }
      } finally {
        if (requestId === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [storageReady, storageBackend]
  );

  // Carrega dados quando o backend fica pronto, troca de armazenamento ou o período selecionado muda
  useEffect(() => {
    if (!storageReady) return;
    void refreshAll({ silent: hasLoadedOnceRef.current });
  }, [storageReady, dateRange.startDate, dateRange.endDate, storageVersion, refreshAll]);

  // Sincronização em tempo real conforme o backend ativo
  useEffect(() => {
    if (!storageReady) return;

    const scheduleRefresh = () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        void refreshAll({ silent: true });
      }, 200);
    };

    // 1. Supabase Realtime
    const activeSupabase = storageBackend === 'supabase' ? getSupabaseClient() : null;
    if (storageBackend === 'supabase' && activeSupabase) {
      const client = activeSupabase;
      const channel = client
        .channel('finances-app-realtime')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'categories' },
          scheduleRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'transactions' },
          scheduleRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'fixed_expenses' },
          scheduleRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'fixed_expense_payments' },
          scheduleRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'investments' },
          scheduleRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'investment_movements' },
          scheduleRefresh
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            setRealtimeStatus('connected');
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            setRealtimeStatus('disconnected');
          } else {
            setRealtimeStatus('connecting');
          }
        });

      return () => {
        if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
        void client.removeChannel(channel);
      };
    }

    // 2. Servidor local (SSE na Web)
    if (storageBackend === 'local-server' && localApiUrl) {
      if (Platform.OS === 'web' && typeof EventSource !== 'undefined') {
        const es = new EventSource(`${localApiUrl}/api/events`);
        es.onopen = () => setRealtimeStatus('connected');
        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as { type?: string };
            if (payload.type === 'changed') {
              scheduleRefresh();
            }
          } catch {
            // ignora mensagem malformada
          }
        };
        es.onerror = () => setRealtimeStatus('local');
        return () => {
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          es.close();
        };
      }
      setRealtimeStatus('local');
      return;
    }

    // 3. Dispositivo local (AsyncStorage + evento storage entre abas Web)
    setRealtimeStatus('local');
    const unsubLocal = subscribeLocalDeviceChanges(scheduleRefresh);
    let removeStorageListener: (() => void) | undefined;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handleStorage = (event: StorageEvent) => {
        if (event.key === LOCAL_STORAGE_KEY) {
          scheduleRefresh();
        }
      };
      window.addEventListener('storage', handleStorage);
      removeStorageListener = () => window.removeEventListener('storage', handleStorage);
    }

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      unsubLocal();
      removeStorageListener?.();
    };
  }, [storageReady, storageBackend, localApiUrl, storageVersion, refreshAll]);

  const selectPreset = useCallback((preset: Exclude<PeriodPreset, 'custom'>) => {
    setDateRange(buildDateRangeForPreset(preset));
  }, []);

  const setCustomDateRange = useCallback((startDate: string, endDate: string) => {
    const start = startDate <= endDate ? startDate : endDate;
    const end = startDate <= endDate ? endDate : startDate;
    setDateRange({
      startDate: start,
      endDate: end,
      preset: detectPresetForRange(start, end),
    });
  }, []);

  const shiftPeriod = useCallback((direction: -1 | 1) => {
    setDateRange((prev) => shiftDateRange(prev, direction));
  }, []);

  const resetToCurrentMonth = useCallback(() => {
    setDateRange(buildDateRangeForPreset('this_month'));
  }, []);

  const isSingleMonth = useMemo(
    () => Boolean(isSingleFullMonth(dateRange.startDate, dateRange.endDate)),
    [dateRange.startDate, dateRange.endDate]
  );

  const periodLabel = useMemo(() => formatDateRangeLabel(dateRange), [dateRange]);

  const categoriesMap = useMemo(() => buildCategoriesMap(categories), [categories]);

  const periodTransactions = useMemo(
    () =>
      transactions.filter((tx) => {
        const txDate = tx.date.slice(0, 10);
        return txDate >= dateRange.startDate && txDate <= dateRange.endDate;
      }),
    [transactions, dateRange.startDate, dateRange.endDate]
  );

  const fixedPeriodItems = useMemo(
    () =>
      getFixedExpensesForPeriod(
        fixedExpenses,
        fixedPayments,
        categoriesMap,
        dateRange.startDate,
        dateRange.endDate
      ),
    [fixedExpenses, fixedPayments, categoriesMap, dateRange.startDate, dateRange.endDate]
  );

  const periodSummary = useMemo(
    () =>
      computePeriodSummary(
        transactions,
        fixedPeriodItems,
        dateRange.startDate,
        dateRange.endDate
      ),
    [transactions, fixedPeriodItems, dateRange.startDate, dateRange.endDate]
  );

  const categoryBreakdown = useMemo(
    () =>
      computeCategoryBreakdownForPeriod(
        transactions,
        fixedPeriodItems,
        categoriesMap,
        dateRange.startDate,
        dateRange.endDate
      ),
    [transactions, fixedPeriodItems, categoriesMap, dateRange.startDate, dateRange.endDate]
  );

  const evolutionSeries = useMemo(
    () =>
      computePeriodEvolution(
        transactions,
        fixedExpenses,
        fixedPayments,
        categoriesMap,
        dateRange.startDate,
        dateRange.endDate
      ),
    [transactions, fixedExpenses, fixedPayments, categoriesMap, dateRange.startDate, dateRange.endDate]
  );

  const investmentsMap = useMemo(() => buildInvestmentsMap(investments), [investments]);

  const periodInvestmentMovements = useMemo(
    () =>
      investmentMovements.filter((mov) => {
        const movDate = mov.date.slice(0, 10);
        return movDate >= dateRange.startDate && movDate <= dateRange.endDate;
      }),
    [investmentMovements, dateRange.startDate, dateRange.endDate]
  );

  const investmentPositions = useMemo(
    () => computeInvestmentPositions(investments, investmentMovements),
    [investments, investmentMovements]
  );

  const portfolioSummary = useMemo(
    () => computePortfolioSummary(investmentPositions),
    [investmentPositions]
  );

  const investmentAllocation = useMemo(
    () => computeInvestmentAllocation(investmentPositions),
    [investmentPositions]
  );

  const periodInvestmentSummary = useMemo(
    () =>
      computePeriodInvestmentSummary(
        investmentMovements,
        dateRange.startDate,
        dateRange.endDate
      ),
    [investmentMovements, dateRange.startDate, dateRange.endDate]
  );

  const toggleFixedPayment = useCallback(
    async (item: FixedExpenseMonthItem) => {
      const targetMonthKey = item.monthKey;
      const nextIsPaid = !item.isPaid;
      const nextPaidAt = nextIsPaid ? new Date().toISOString() : null;
      const amount = item.effectiveAmount;
      const previousPayments = fixedPayments;

      const optimisticPayment: FixedExpensePayment = {
        id: item.payment?.id ?? `temp-${item.fixedExpense.id}-${targetMonthKey}`,
        fixed_expense_id: item.fixedExpense.id,
        month_key: targetMonthKey,
        amount,
        is_paid: nextIsPaid,
        paid_at: nextPaidAt,
      };

      setFixedPayments((prev) => {
        const idx = prev.findIndex(
          (p) =>
            p.fixed_expense_id === item.fixedExpense.id && p.month_key === targetMonthKey
        );
        if (idx >= 0) {
          const clone = [...prev];
          clone[idx] = optimisticPayment;
          return clone;
        }
        return [...prev, optimisticPayment];
      });

      try {
        const saved = await upsertFixedExpensePayment({
          fixedExpenseId: item.fixedExpense.id,
          monthKey: targetMonthKey,
          amount,
          isPaid: nextIsPaid,
          paidAt: nextPaidAt,
        });

        setFixedPayments((prev) => {
          const idx = prev.findIndex(
            (p) =>
              p.fixed_expense_id === item.fixedExpense.id && p.month_key === targetMonthKey
          );
          if (idx >= 0) {
            const clone = [...prev];
            clone[idx] = saved;
            return clone;
          }
          return [...prev, saved];
        });
        setLastSyncedAt(new Date());
      } catch (err) {
        setFixedPayments(previousPayments);
        throw err;
      }
    },
    [fixedPayments]
  );

  const updateFixedMonthAmount = useCallback(
    async (item: FixedExpenseMonthItem, newAmount: number) => {
      const targetMonthKey = item.monthKey;
      const previousPayments = fixedPayments;
      const optimisticPayment: FixedExpensePayment = {
        id: item.payment?.id ?? `temp-${item.fixedExpense.id}-${targetMonthKey}`,
        fixed_expense_id: item.fixedExpense.id,
        month_key: targetMonthKey,
        amount: newAmount,
        is_paid: item.isPaid,
        paid_at: item.paidAt,
      };

      setFixedPayments((prev) => {
        const idx = prev.findIndex(
          (p) =>
            p.fixed_expense_id === item.fixedExpense.id && p.month_key === targetMonthKey
        );
        if (idx >= 0) {
          const clone = [...prev];
          clone[idx] = optimisticPayment;
          return clone;
        }
        return [...prev, optimisticPayment];
      });

      try {
        const saved = await upsertFixedExpensePayment({
          fixedExpenseId: item.fixedExpense.id,
          monthKey: targetMonthKey,
          amount: newAmount,
          isPaid: item.isPaid,
          paidAt: item.paidAt,
        });

        setFixedPayments((prev) => {
          const idx = prev.findIndex(
            (p) =>
              p.fixed_expense_id === item.fixedExpense.id && p.month_key === targetMonthKey
          );
          if (idx >= 0) {
            const clone = [...prev];
            clone[idx] = saved;
            return clone;
          }
          return [...prev, saved];
        });
        setLastSyncedAt(new Date());
      } catch (err) {
        setFixedPayments(previousPayments);
        throw err;
      }
    },
    [fixedPayments]
  );

  const loadDemoDataAction = useCallback(async () => {
    await loadDemoData(selectedMonthRef.current);
    await refreshAll({ silent: true });
  }, [refreshAll]);

  const resetLocalDataAction = useCallback(async () => {
    await resetLocalData();
    await refreshAll({ silent: true });
  }, [refreshAll]);

  const openSupabaseGuide = useCallback(() => setSupabaseGuideVisible(true), []);
  const closeSupabaseGuide = useCallback(() => setSupabaseGuideVisible(false), []);

  const rememberCategory = useCallback((type: 'expense' | 'income', categoryId: string) => {
    setLastUsedCategoryId((prev) => ({ ...prev, [type]: categoryId }));
  }, []);

  const openQuickEntry = useCallback((options?: QuickEntryOptions) => {
    if (options?.editingTransaction) {
      const tx = options.editingTransaction;
      setEditingTransaction(tx);
      setQuickEntryInitialMode(
        tx.type === 'income' ? 'income' : tx.is_installment ? 'installment' : 'eventual'
      );
      setQuickEntryInitialInvestmentId(null);
      setQuickEntryInitialMovementType('contribution');
    } else {
      setEditingTransaction(null);
      setQuickEntryInitialMode(options?.initialMode ?? 'eventual');
      setQuickEntryInitialInvestmentId(options?.initialInvestmentId ?? null);
      setQuickEntryInitialMovementType(options?.initialMovementType ?? 'contribution');
    }
    setQuickEntryVisible(true);
  }, []);

  const closeQuickEntry = useCallback(() => {
    setQuickEntryVisible(false);
    setEditingTransaction(null);
    setQuickEntryInitialInvestmentId(null);
    setQuickEntryInitialMovementType('contribution');
  }, []);

  const value = useMemo<FinanceContextValue>(
    () => ({
      storageBackend,
      localApiUrl,
      storageConfig,
      storageReady,
      updateStorageConfig,
      resetStorageConfig,
      dateRange,
      setDateRange,
      selectPreset,
      setCustomDateRange,
      shiftPeriod,
      resetToCurrentMonth,
      selectedMonth,
      isSingleMonth,
      periodLabel,
      categories,
      categoriesMap,
      fixedExpenses,
      transactions,
      fixedPayments,
      investments,
      investmentsMap,
      investmentMovements,
      periodTransactions,
      fixedPeriodItems,
      periodSummary,
      categoryBreakdown,
      evolutionSeries,
      periodInvestmentMovements,
      investmentPositions,
      portfolioSummary,
      investmentAllocation,
      periodInvestmentSummary,
      loading,
      refreshing,
      error,
      schemaMissing,
      realtimeStatus,
      lastSyncedAt,
      refreshAll,
      toggleFixedPayment,
      updateFixedMonthAmount,
      loadDemoDataAction,
      resetLocalDataAction,
      supabaseGuideVisible,
      openSupabaseGuide,
      closeSupabaseGuide,
      lastUsedCategoryId,
      rememberCategory,
      quickEntryVisible,
      quickEntryInitialMode,
      quickEntryInitialInvestmentId,
      quickEntryInitialMovementType,
      editingTransaction,
      openQuickEntry,
      closeQuickEntry,
    }),
    [
      storageBackend,
      localApiUrl,
      storageConfig,
      storageReady,
      updateStorageConfig,
      resetStorageConfig,
      dateRange,
      selectPreset,
      setCustomDateRange,
      shiftPeriod,
      resetToCurrentMonth,
      selectedMonth,
      isSingleMonth,
      periodLabel,
      categories,
      categoriesMap,
      fixedExpenses,
      transactions,
      fixedPayments,
      investments,
      investmentsMap,
      investmentMovements,
      periodTransactions,
      fixedPeriodItems,
      periodSummary,
      categoryBreakdown,
      evolutionSeries,
      periodInvestmentMovements,
      investmentPositions,
      portfolioSummary,
      investmentAllocation,
      periodInvestmentSummary,
      loading,
      refreshing,
      error,
      schemaMissing,
      realtimeStatus,
      lastSyncedAt,
      refreshAll,
      toggleFixedPayment,
      updateFixedMonthAmount,
      loadDemoDataAction,
      resetLocalDataAction,
      supabaseGuideVisible,
      openSupabaseGuide,
      closeSupabaseGuide,
      lastUsedCategoryId,
      rememberCategory,
      quickEntryVisible,
      quickEntryInitialMode,
      quickEntryInitialInvestmentId,
      quickEntryInitialMovementType,
      editingTransaction,
      openQuickEntry,
      closeQuickEntry,
    ]
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error('useFinance deve ser usado dentro de um FinanceProvider.');
  }
  return ctx;
}
