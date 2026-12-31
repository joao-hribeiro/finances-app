import { getActiveBackend } from '@/lib/storageMode';
import type {
  Category,
  ClassificationSource,
  FixedExpense,
  FixedExpensePayment,
  Investment,
  InvestmentCategory,
  InvestmentInsert,
  InvestmentMovement,
  InvestmentMovementInsert,
  InvestmentMovementType,
  Transaction,
  TransactionInsert,
  TransactionType,
} from '@/types/finance';
import * as localDevice from './localDeviceBackend';
import * as localServer from './localServerBackend';
import * as supabaseBackend from './supabaseBackend';

export { isSchemaMissingError } from './supabaseBackend';
export { LOCAL_STORAGE_KEY, subscribeLocalDeviceChanges } from './localDeviceBackend';

function getBackend() {
  const mode = getActiveBackend();
  if (mode === 'supabase') return supabaseBackend;
  if (mode === 'local-server') return localServer;
  return localDevice;
}

export async function fetchCategories(): Promise<Category[]> {
  return getBackend().fetchCategories();
}

export async function createCategory(input: {
  name: string;
  type: TransactionType;
  icon: string;
  color?: string | null;
}): Promise<Category> {
  return getBackend().createCategory(input);
}

export async function updateCategory(
  id: string,
  patch: { name?: string; icon?: string; color?: string | null; is_archived?: boolean }
): Promise<Category> {
  return getBackend().updateCategory(id, patch);
}

export async function setCategoryArchived(id: string, isArchived: boolean): Promise<Category> {
  return getBackend().updateCategory(id, { is_archived: isArchived });
}

export async function fetchFixedExpenses(): Promise<FixedExpense[]> {
  return getBackend().fetchFixedExpenses();
}

export async function createFixedExpense(input: {
  title: string;
  default_amount: number;
  category_id: string;
  due_day: number;
}): Promise<FixedExpense> {
  return getBackend().createFixedExpense(input);
}

export async function updateFixedExpense(
  id: string,
  patch: {
    title?: string;
    default_amount?: number;
    category_id?: string;
    due_day?: number;
    is_active?: boolean;
  }
): Promise<FixedExpense> {
  return getBackend().updateFixedExpense(id, patch);
}

export async function setFixedExpenseActive(id: string, isActive: boolean): Promise<FixedExpense> {
  return getBackend().updateFixedExpense(id, { is_active: isActive });
}

export async function upsertFixedExpensePayment(input: {
  fixedExpenseId: string;
  monthKey: string;
  amount: number;
  isPaid: boolean;
  paidAt: string | null;
}): Promise<FixedExpensePayment> {
  return getBackend().upsertFixedExpensePayment(input);
}

export async function fetchWindowData(monthKeys: string[]): Promise<{
  transactions: Transaction[];
  fixedPayments: FixedExpensePayment[];
}> {
  return getBackend().fetchWindowData(monthKeys);
}

export async function createTransaction(input: TransactionInsert): Promise<Transaction> {
  return getBackend().createTransaction(input);
}

export async function createInstallmentTransactions(
  rows: TransactionInsert[]
): Promise<Transaction[]> {
  return getBackend().createInstallmentTransactions(rows);
}

export async function updateTransaction(
  id: string,
  patch: {
    title?: string;
    amount?: number;
    category_id?: string;
    date?: string;
    notes?: string | null;
    classification_source?: ClassificationSource | null;
  }
): Promise<Transaction> {
  return getBackend().updateTransaction(id, patch);
}

export async function updateInstallmentSeries(
  groupId: string,
  patch: {
    title?: string;
    amount?: number;
    category_id?: string;
    notes?: string | null;
  }
): Promise<void> {
  return getBackend().updateInstallmentSeries(groupId, patch);
}

export async function deleteTransaction(id: string): Promise<void> {
  return getBackend().deleteTransaction(id);
}

export async function deleteInstallmentSeries(groupId: string): Promise<void> {
  return getBackend().deleteInstallmentSeries(groupId);
}

export async function fetchIncomesByMonth(monthKey: string): Promise<Transaction[]> {
  return getBackend().fetchIncomesByMonth(monthKey);
}

export async function duplicateIncomesToMonth(
  incomes: Transaction[],
  targetMonthKey: string
): Promise<Transaction[]> {
  return getBackend().duplicateIncomesToMonth(incomes, targetMonthKey);
}

export async function fetchInvestments(): Promise<Investment[]> {
  return getBackend().fetchInvestments();
}

export async function createInvestment(input: InvestmentInsert): Promise<Investment> {
  return getBackend().createInvestment(input);
}

export async function updateInvestment(
  id: string,
  patch: {
    name?: string;
    category?: InvestmentCategory;
    institution?: string | null;
    current_balance?: number;
    notes?: string | null;
    is_archived?: boolean;
  }
): Promise<Investment> {
  return getBackend().updateInvestment(id, patch);
}

export async function deleteInvestment(id: string): Promise<void> {
  return getBackend().deleteInvestment(id);
}

export async function fetchInvestmentMovements(): Promise<InvestmentMovement[]> {
  return getBackend().fetchInvestmentMovements();
}

export async function createInvestmentMovement(
  input: InvestmentMovementInsert,
  options?: { syncBalance?: boolean }
): Promise<InvestmentMovement> {
  return getBackend().createInvestmentMovement(input, options);
}

export async function updateInvestmentMovement(
  id: string,
  patch: {
    investment_id?: string;
    type?: InvestmentMovementType;
    amount?: number;
    date?: string;
    notes?: string | null;
  }
): Promise<InvestmentMovement> {
  return getBackend().updateInvestmentMovement(id, patch);
}

export async function deleteInvestmentMovement(
  id: string,
  options?: { revertBalance?: boolean }
): Promise<void> {
  return getBackend().deleteInvestmentMovement(id, options);
}

export async function fetchAllDataForExport(): Promise<{
  categories: Category[];
  transactions: Transaction[];
  fixedExpenses: FixedExpense[];
  fixedExpensePayments: FixedExpensePayment[];
  investments: Investment[];
  investmentMovements: InvestmentMovement[];
}> {
  return getBackend().fetchAllDataForExport();
}

export async function loadDemoData(baseMonthKey?: string): Promise<void> {
  const mode = getActiveBackend();
  if (mode === 'local-server') {
    await localServer.loadDemoData(baseMonthKey);
    return;
  }
  if (mode === 'local-device') {
    await localDevice.loadDemoData(baseMonthKey);
    return;
  }
  throw new Error('Dados de exemplo estão disponíveis apenas no modo local.');
}

export async function resetLocalData(): Promise<void> {
  const mode = getActiveBackend();
  if (mode === 'local-server') {
    await localServer.resetLocalData();
    return;
  }
  if (mode === 'local-device') {
    await localDevice.resetLocalData();
    return;
  }
  throw new Error('Limpeza local está disponível apenas no modo local.');
}
