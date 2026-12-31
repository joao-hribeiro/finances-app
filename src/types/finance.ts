export type TransactionType = 'expense' | 'income';

export type EntryMode = 'eventual' | 'installment' | 'income';

export type InstallmentAmountMode = 'total' | 'per_installment';

export type ExportScope = 'period' | 'all';

export type PeriodPreset =
  | 'this_month'
  | 'last_month'
  | 'last_7_days'
  | 'last_30_days'
  | 'last_3_months'
  | 'last_6_months'
  | 'this_year'
  | 'last_year'
  | 'custom';

export interface DateRange {
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string; // YYYY-MM-DD (inclusive)
  preset: PeriodPreset;
}

export type StorageBackendType = 'supabase' | 'local-server' | 'local-device';

export type RealtimeStatus =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'local'
  | 'unconfigured';

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  icon: string;
  color?: string | null;
  is_archived: boolean;
  created_at: string;
}

export type TransactionSource = 'manual' | 'pluggy';

export type ClassificationSource = 'rule' | 'history' | 'pluggy' | 'ai' | 'fallback';

export interface Transaction {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  category_id: string;
  date: string; // YYYY-MM-DD
  is_installment: boolean;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  notes: string | null;
  created_at: string;
  external_id?: string | null;
  institution?: string | null;
  source?: TransactionSource;
  classification_source?: ClassificationSource | null;
}

export interface TransactionInsert {
  title: string;
  amount: number;
  type: TransactionType;
  category_id: string;
  date: string;
  is_installment: boolean;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  notes: string | null;
  external_id?: string | null;
  institution?: string | null;
  source?: TransactionSource;
  classification_source?: ClassificationSource | null;
}

export interface FixedExpense {
  id: string;
  title: string;
  default_amount: number;
  category_id: string;
  due_day: number; // 1..31
  is_active: boolean;
  created_at: string;
}

export interface FixedExpensePayment {
  id: string;
  fixed_expense_id: string;
  month_key: string; // YYYY-MM
  amount: number;
  is_paid: boolean;
  paid_at: string | null;
}

export interface FixedExpenseMonthItem {
  fixedExpense: FixedExpense;
  category: Category | null;
  payment: FixedExpensePayment | null;
  effectiveAmount: number;
  isPaid: boolean;
  paidAt: string | null;
  isOverridden: boolean;
  monthKey: string; // YYYY-MM
  dueDate: string; // YYYY-MM-DD
}

export interface MonthlySummary {
  monthKey: string;
  totalIncome: number;
  eventualExpenses: number;
  installmentExpenses: number;
  fixedExpensesTotal: number;
  fixedPaidTotal: number;
  fixedPendingTotal: number;
  fixedPaidCount: number;
  fixedTotalCount: number;
  totalExpenses: number;
  balance: number;
}

export interface PeriodSummary {
  startDate: string;
  endDate: string;
  monthCount: number;
  totalIncome: number;
  eventualExpenses: number;
  installmentExpenses: number;
  fixedExpensesTotal: number;
  fixedPaidTotal: number;
  fixedPendingTotal: number;
  fixedPaidCount: number;
  fixedTotalCount: number;
  totalExpenses: number;
  balance: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  icon: string;
  amount: number;
  percentage: number;
  color: string;
}

export interface MonthlyEvolutionPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  income: number;
  expenses: number;
  balance: number;
}
