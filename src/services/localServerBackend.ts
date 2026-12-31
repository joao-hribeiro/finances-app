import { getLocalApiBaseUrl } from '@/lib/storageMode';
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
import { buildDateInMonth, getMonthRange } from '@/utils/dates';
import type { LocalDatabaseState } from '@/utils/demoData';

function requireBaseUrl(): string {
  const url = getLocalApiBaseUrl();
  if (!url) throw new Error('Endereço do servidor local não encontrado.');
  return url;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = requireBaseUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Erro HTTP ${res.status} no servidor local.`;
    throw new Error(message);
  }

  return data as T;
}

async function fetchState(): Promise<LocalDatabaseState> {
  return apiRequest<LocalDatabaseState>('/api/state', { method: 'GET' });
}

export async function fetchCategories(): Promise<Category[]> {
  const state = await fetchState();
  return [...state.categories].sort((a, b) =>
    a.type !== b.type ? a.type.localeCompare(b.type) : a.name.localeCompare(b.name, 'pt-BR')
  );
}

export async function createCategory(input: {
  name: string;
  type: TransactionType;
  icon: string;
  color?: string | null;
}): Promise<Category> {
  return apiRequest<Category>('/api/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateCategory(
  id: string,
  patch: { name?: string; icon?: string; color?: string | null; is_archived?: boolean }
): Promise<Category> {
  return apiRequest<Category>(`/api/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function fetchFixedExpenses(): Promise<FixedExpense[]> {
  const state = await fetchState();
  return [...state.fixedExpenses].sort((a, b) =>
    a.due_day !== b.due_day ? a.due_day - b.due_day : a.title.localeCompare(b.title, 'pt-BR')
  );
}

export async function createFixedExpense(input: {
  title: string;
  default_amount: number;
  category_id: string;
  due_day: number;
}): Promise<FixedExpense> {
  return apiRequest<FixedExpense>('/api/fixed-expenses', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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
  return apiRequest<FixedExpense>(`/api/fixed-expenses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function upsertFixedExpensePayment(input: {
  fixedExpenseId: string;
  monthKey: string;
  amount: number;
  isPaid: boolean;
  paidAt: string | null;
}): Promise<FixedExpensePayment> {
  return apiRequest<FixedExpensePayment>('/api/fixed-payments', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function fetchWindowData(monthKeys: string[]): Promise<{
  transactions: Transaction[];
  fixedPayments: FixedExpensePayment[];
}> {
  const state = await fetchState();
  if (monthKeys.length === 0) return { transactions: [], fixedPayments: [] };
  const startDate = getMonthRange(monthKeys[0]).start;
  const endDate = getMonthRange(monthKeys[monthKeys.length - 1]).end;
  const monthSet = new Set(monthKeys);

  return {
    transactions: state.transactions
      .filter((tx) => tx.date >= startDate && tx.date <= endDate)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.created_at.localeCompare(a.created_at);
      }),
    fixedPayments: state.fixedExpensePayments.filter((p) => monthSet.has(p.month_key)),
  };
}

export async function createTransaction(input: TransactionInsert): Promise<Transaction> {
  return apiRequest<Transaction>('/api/transactions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createInstallmentTransactions(
  rows: TransactionInsert[]
): Promise<Transaction[]> {
  return apiRequest<Transaction[]>('/api/transactions/batch', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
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
  return apiRequest<Transaction>(`/api/transactions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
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
  await apiRequest<{ ok: boolean }>(
    `/api/transactions/series/${encodeURIComponent(groupId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

export async function deleteTransaction(id: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function deleteInstallmentSeries(groupId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/transactions/series/${encodeURIComponent(groupId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function fetchIncomesByMonth(monthKey: string): Promise<Transaction[]> {
  const state = await fetchState();
  const { start, end } = getMonthRange(monthKey);
  return state.transactions
    .filter((tx) => tx.type === 'income' && tx.date >= start && tx.date <= end)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.title.localeCompare(b.title, 'pt-BR');
    });
}

export async function duplicateIncomesToMonth(
  incomes: Transaction[],
  targetMonthKey: string
): Promise<Transaction[]> {
  const rows: TransactionInsert[] = incomes.map((income) => {
    const day = parseInt(income.date.slice(8, 10), 10) || 1;
    return {
      title: income.title,
      amount: Number(income.amount),
      type: 'income',
      category_id: income.category_id,
      date: buildDateInMonth(targetMonthKey, day),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: income.notes,
    };
  });
  return createInstallmentTransactions(rows);
}

export async function fetchInvestments(): Promise<Investment[]> {
  const state = await fetchState();
  const list = Array.isArray(state.investments) ? state.investments : [];
  return [...list].sort((a, b) => {
    if (a.is_archived !== b.is_archived) return a.is_archived ? 1 : -1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export async function createInvestment(input: InvestmentInsert): Promise<Investment> {
  return apiRequest<Investment>('/api/investments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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
  return apiRequest<Investment>(`/api/investments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteInvestment(id: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/investments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchInvestmentMovements(): Promise<InvestmentMovement[]> {
  const state = await fetchState();
  const list = Array.isArray(state.investmentMovements) ? state.investmentMovements : [];
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.created_at.localeCompare(a.created_at);
  });
}

export async function createInvestmentMovement(
  input: InvestmentMovementInsert,
  options?: { syncBalance?: boolean }
): Promise<InvestmentMovement> {
  return apiRequest<InvestmentMovement>('/api/investment-movements', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      syncBalance: options?.syncBalance !== false,
    }),
  });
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
  return apiRequest<InvestmentMovement>(
    `/api/investment-movements/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

export async function deleteInvestmentMovement(
  id: string,
  options?: { revertBalance?: boolean }
): Promise<void> {
  const query = options?.revertBalance ? '?revertBalance=1' : '';
  await apiRequest<{ ok: boolean }>(
    `/api/investment-movements/${encodeURIComponent(id)}${query}`,
    {
      method: 'DELETE',
    }
  );
}

export async function fetchAllDataForExport(): Promise<LocalDatabaseState> {
  const state = await fetchState();
  const investments = Array.isArray(state.investments) ? state.investments : [];
  const investmentMovements = Array.isArray(state.investmentMovements)
    ? state.investmentMovements
    : [];
  return {
    categories: [...state.categories].sort((a, b) =>
      a.type !== b.type ? a.type.localeCompare(b.type) : a.name.localeCompare(b.name, 'pt-BR')
    ),
    transactions: [...state.transactions].sort((a, b) => a.date.localeCompare(b.date)),
    fixedExpenses: [...state.fixedExpenses].sort((a, b) =>
      a.due_day !== b.due_day ? a.due_day - b.due_day : a.title.localeCompare(b.title, 'pt-BR')
    ),
    fixedExpensePayments: [...state.fixedExpensePayments].sort((a, b) =>
      a.month_key.localeCompare(b.month_key)
    ),
    investments: [...investments].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    investmentMovements: [...investmentMovements].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function loadDemoData(baseMonthKey?: string): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/demo-seed', {
    method: 'POST',
    body: JSON.stringify({ baseMonthKey }),
  });
}

export async function resetLocalData(): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/reset', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
