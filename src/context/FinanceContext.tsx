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
import { resolveStorageBackend } from '@/lib/storageMode';
import { supabase } from '@/lib/supabase';
import {
  fetchCategories,
  fetchFixedExpenses,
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
  EntryMode,
  FixedExpense,
  FixedExpenseMonthItem,
  FixedExpensePayment,
  MonthlyEvolutionPoint,
  MonthlySummary,
  RealtimeStatus,
  StorageBackendType,
  Transaction,
} from '@/types/finance';
import {
  buildCategoriesMap,
  computeCategoryBreakdown,
  computeMonthlySummary,
  computeSixMonthEvolution,
  getFixedExpensesForMonth,
} from '@/utils/calculations';
import {
  getCurrentMonthKey,
  getLastNMonthKeys,
  getMonthKeyFromIsoDate,
  shiftMonthKey,
} from '@/utils/dates';

export interface QuickEntryOptions {
  initialMode?: EntryMode;
  editingTransaction?: Transaction | null;
}

interface FinanceContextValue {
  // Backend / modo de armazenamento
  storageBackend: StorageBackendType;
  localApiUrl: string | null;
  storageReady: boolean;

  // Competência
  selectedMonth: string;
  setSelectedMonth: (monthKey: string) => void;
  goToPrevMonth: () => void;
  goToNextMonth: () => void;
  goToCurrentMonth: () => void;

  // Dados brutos
  categories: Category[];
  categoriesMap: Map<string, Category>;
  fixedExpenses: FixedExpense[];
  transactions: Transaction[];
  fixedPayments: FixedExpensePayment[];

  // Derivados do mês selecionado
  monthTransactions: Transaction[];
  fixedMonthItems: FixedExpenseMonthItem[];
  monthlySummary: MonthlySummary;
  categoryBreakdown: CategoryBreakdownItem[];
  evolutionSeries: MonthlyEvolutionPoint[];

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
  editingTransaction: Transaction | null;
  openQuickEntry: (options?: QuickEntryOptions) => void;
  closeQuickEntry: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [storageBackend, setStorageBackend] = useState<StorageBackendType>('local-device');
  const [localApiUrl, setLocalApiUrl] = useState<string | null>(null);
  const [storageReady, setStorageReady] = useState<boolean>(false);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [categories, setCategories] = useState<Category[]>([]);
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fixedPayments, setFixedPayments] = useState<FixedExpensePayment[]>([]);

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
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  const selectedMonthRef = useRef(selectedMonth);
  selectedMonthRef.current = selectedMonth;

  const hasLoadedOnceRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Detecta backend (Supabase -> Servidor Local -> Dispositivo Local)
  useEffect(() => {
    let active = true;
    resolveStorageBackend().then((cfg) => {
      if (!active) return;
      setStorageBackend(cfg.backend);
      setLocalApiUrl(cfg.apiBaseUrl);
      setStorageReady(true);
    });
    return () => {
      active = false;
    };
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

      try {
        const monthKeys = getLastNMonthKeys(selectedMonthRef.current, 6);
        const [cats, fixed, windowData] = await Promise.all([
          fetchCategories(),
          fetchFixedExpenses(),
          fetchWindowData(monthKeys),
        ]);

        setCategories(cats);
        setFixedExpenses(fixed);
        setTransactions(windowData.transactions);
        setFixedPayments(windowData.fixedPayments);
        setSchemaMissing(false);
        setError(null);
        setLastSyncedAt(new Date());
        hasLoadedOnceRef.current = true;
      } catch (err) {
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
        setLoading(false);
        setRefreshing(false);
      }
    },
    [storageReady, storageBackend]
  );

  // Carrega dados quando o backend fica pronto ou o mês selecionado muda
  useEffect(() => {
    if (!storageReady) return;
    void refreshAll({ silent: hasLoadedOnceRef.current });
  }, [storageReady, selectedMonth, refreshAll]);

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
    if (storageBackend === 'supabase' && supabase) {
      const client = supabase;
      const channel = client
        .channel('financeiro-realtime')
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
  }, [storageReady, storageBackend, localApiUrl, refreshAll]);

  const goToPrevMonth = useCallback(() => {
    setSelectedMonth((prev) => shiftMonthKey(prev, -1));
  }, []);

  const goToNextMonth = useCallback(() => {
    setSelectedMonth((prev) => shiftMonthKey(prev, 1));
  }, []);

  const goToCurrentMonth = useCallback(() => {
    setSelectedMonth(getCurrentMonthKey());
  }, []);

  const categoriesMap = useMemo(() => buildCategoriesMap(categories), [categories]);

  const monthTransactions = useMemo(
    () => transactions.filter((tx) => getMonthKeyFromIsoDate(tx.date) === selectedMonth),
    [transactions, selectedMonth]
  );

  const fixedMonthItems = useMemo(
    () => getFixedExpensesForMonth(fixedExpenses, fixedPayments, categoriesMap, selectedMonth),
    [fixedExpenses, fixedPayments, categoriesMap, selectedMonth]
  );

  const monthlySummary = useMemo(
    () => computeMonthlySummary(transactions, fixedMonthItems, selectedMonth),
    [transactions, fixedMonthItems, selectedMonth]
  );

  const categoryBreakdown = useMemo(
    () => computeCategoryBreakdown(transactions, fixedMonthItems, categoriesMap, selectedMonth),
    [transactions, fixedMonthItems, categoriesMap, selectedMonth]
  );

  const evolutionSeries = useMemo(
    () =>
      computeSixMonthEvolution(
        transactions,
        fixedExpenses,
        fixedPayments,
        categoriesMap,
        selectedMonth
      ),
    [transactions, fixedExpenses, fixedPayments, categoriesMap, selectedMonth]
  );

  const toggleFixedPayment = useCallback(
    async (item: FixedExpenseMonthItem) => {
      const nextIsPaid = !item.isPaid;
      const nextPaidAt = nextIsPaid ? new Date().toISOString() : null;
      const amount = item.effectiveAmount;
      const previousPayments = fixedPayments;

      const optimisticPayment: FixedExpensePayment = {
        id: item.payment?.id ?? `temp-${item.fixedExpense.id}-${selectedMonth}`,
        fixed_expense_id: item.fixedExpense.id,
        month_key: selectedMonth,
        amount,
        is_paid: nextIsPaid,
        paid_at: nextPaidAt,
      };

      setFixedPayments((prev) => {
        const idx = prev.findIndex(
          (p) =>
            p.fixed_expense_id === item.fixedExpense.id && p.month_key === selectedMonth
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
          monthKey: selectedMonth,
          amount,
          isPaid: nextIsPaid,
          paidAt: nextPaidAt,
        });

        setFixedPayments((prev) => {
          const idx = prev.findIndex(
            (p) =>
              p.fixed_expense_id === item.fixedExpense.id && p.month_key === selectedMonth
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
    [fixedPayments, selectedMonth]
  );

  const updateFixedMonthAmount = useCallback(
    async (item: FixedExpenseMonthItem, newAmount: number) => {
      const previousPayments = fixedPayments;
      const optimisticPayment: FixedExpensePayment = {
        id: item.payment?.id ?? `temp-${item.fixedExpense.id}-${selectedMonth}`,
        fixed_expense_id: item.fixedExpense.id,
        month_key: selectedMonth,
        amount: newAmount,
        is_paid: item.isPaid,
        paid_at: item.paidAt,
      };

      setFixedPayments((prev) => {
        const idx = prev.findIndex(
          (p) =>
            p.fixed_expense_id === item.fixedExpense.id && p.month_key === selectedMonth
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
          monthKey: selectedMonth,
          amount: newAmount,
          isPaid: item.isPaid,
          paidAt: item.paidAt,
        });

        setFixedPayments((prev) => {
          const idx = prev.findIndex(
            (p) =>
              p.fixed_expense_id === item.fixedExpense.id && p.month_key === selectedMonth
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
    [fixedPayments, selectedMonth]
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
    } else {
      setEditingTransaction(null);
      setQuickEntryInitialMode(options?.initialMode ?? 'eventual');
    }
    setQuickEntryVisible(true);
  }, []);

  const closeQuickEntry = useCallback(() => {
    setQuickEntryVisible(false);
    setEditingTransaction(null);
  }, []);

  const value = useMemo<FinanceContextValue>(
    () => ({
      storageBackend,
      localApiUrl,
      storageReady,
      selectedMonth,
      setSelectedMonth,
      goToPrevMonth,
      goToNextMonth,
      goToCurrentMonth,
      categories,
      categoriesMap,
      fixedExpenses,
      transactions,
      fixedPayments,
      monthTransactions,
      fixedMonthItems,
      monthlySummary,
      categoryBreakdown,
      evolutionSeries,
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
      editingTransaction,
      openQuickEntry,
      closeQuickEntry,
    }),
    [
      storageBackend,
      localApiUrl,
      storageReady,
      selectedMonth,
      goToPrevMonth,
      goToNextMonth,
      goToCurrentMonth,
      categories,
      categoriesMap,
      fixedExpenses,
      transactions,
      fixedPayments,
      monthTransactions,
      fixedMonthItems,
      monthlySummary,
      categoryBreakdown,
      evolutionSeries,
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
