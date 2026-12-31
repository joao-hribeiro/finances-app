import AsyncStorage from '@react-native-async-storage/async-storage';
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
import { normalizeHexColor } from '@/utils/categoryColors';
import { buildDateInMonth, getMonthRange } from '@/utils/dates';
import {
  createDefaultCategories,
  createDemoDataset,
  createEmptyDatabase,
  type LocalDatabaseState,
} from '@/utils/demoData';
import { generateUUID } from '@/utils/uuid';

export const LOCAL_STORAGE_KEY = '@financeiro/local-db-v1';

let writeQueue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

export function subscribeLocalDeviceChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

async function readDb(): Promise<LocalDatabaseState> {
  const raw = await AsyncStorage.getItem(LOCAL_STORAGE_KEY);
  if (!raw) {
    const empty = createEmptyDatabase();
    await AsyncStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(empty));
    return empty;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<LocalDatabaseState>;
    return {
      categories:
        Array.isArray(parsed.categories) && parsed.categories.length > 0
          ? parsed.categories
          : createDefaultCategories(),
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      fixedExpenses: Array.isArray(parsed.fixedExpenses) ? parsed.fixedExpenses : [],
      fixedExpensePayments: Array.isArray(parsed.fixedExpensePayments)
        ? parsed.fixedExpensePayments
        : [],
      investments: Array.isArray(parsed.investments) ? parsed.investments : [],
      investmentMovements: Array.isArray(parsed.investmentMovements)
        ? parsed.investmentMovements
        : [],
    };
  } catch {
    const empty = createEmptyDatabase();
    await AsyncStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(empty));
    return empty;
  }
}

function mutateDb<T>(fn: (db: LocalDatabaseState) => T | Promise<T>): Promise<T> {
  const task = writeQueue.then(async () => {
    const db = await readDb();
    const result = await fn(db);
    await AsyncStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(db));
    notifyListeners();
    return result;
  });
  writeQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}

export async function fetchCategories(): Promise<Category[]> {
  const db = await readDb();
  return [...db.categories].sort((a, b) => {
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export async function createCategory(input: {
  name: string;
  type: TransactionType;
  icon: string;
  color?: string | null;
}): Promise<Category> {
  return mutateDb((db) => {
    const name = input.name.trim();
    const dup = db.categories.some(
      (c) => c.type === input.type && c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (dup) {
      throw new Error('Já existe uma categoria com esse nome neste tipo.');
    }
    const created: Category = {
      id: generateUUID(),
      name,
      type: input.type,
      icon: input.icon,
      color: normalizeHexColor(input.color),
      is_archived: false,
      created_at: new Date().toISOString(),
    };
    db.categories.push(created);
    return created;
  });
}

export async function updateCategory(
  id: string,
  patch: { name?: string; icon?: string; color?: string | null; is_archived?: boolean }
): Promise<Category> {
  return mutateDb((db) => {
    const idx = db.categories.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error('Categoria não encontrada.');
    const current = db.categories[idx];
    const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
    const dup = db.categories.some(
      (c) =>
        c.id !== id &&
        c.type === current.type &&
        c.name.trim().toLowerCase() === nextName.toLowerCase()
    );
    if (dup) {
      throw new Error('Já existe uma categoria com esse nome neste tipo.');
    }
    const updated: Category = {
      ...current,
      name: nextName,
      icon: patch.icon !== undefined ? patch.icon : current.icon,
      color: patch.color !== undefined ? normalizeHexColor(patch.color) : current.color,
      is_archived: patch.is_archived !== undefined ? patch.is_archived : current.is_archived,
    };
    db.categories[idx] = updated;
    return updated;
  });
}

export async function fetchFixedExpenses(): Promise<FixedExpense[]> {
  const db = await readDb();
  return [...db.fixedExpenses].sort((a, b) => {
    if (a.due_day !== b.due_day) return a.due_day - b.due_day;
    return a.title.localeCompare(b.title, 'pt-BR');
  });
}

export async function createFixedExpense(input: {
  title: string;
  default_amount: number;
  category_id: string;
  due_day: number;
}): Promise<FixedExpense> {
  return mutateDb((db) => {
    const created: FixedExpense = {
      id: generateUUID(),
      title: input.title.trim(),
      default_amount: Number(input.default_amount),
      category_id: input.category_id,
      due_day: input.due_day,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    db.fixedExpenses.push(created);
    return created;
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
  return mutateDb((db) => {
    const idx = db.fixedExpenses.findIndex((f) => f.id === id);
    if (idx < 0) throw new Error('Gasto fixo não encontrado.');
    const current = db.fixedExpenses[idx];
    const updated: FixedExpense = {
      ...current,
      title: patch.title !== undefined ? patch.title.trim() : current.title,
      default_amount:
        patch.default_amount !== undefined
          ? Number(patch.default_amount)
          : current.default_amount,
      category_id: patch.category_id !== undefined ? patch.category_id : current.category_id,
      due_day: patch.due_day !== undefined ? patch.due_day : current.due_day,
      is_active: patch.is_active !== undefined ? patch.is_active : current.is_active,
    };
    db.fixedExpenses[idx] = updated;
    return updated;
  });
}

export async function upsertFixedExpensePayment(input: {
  fixedExpenseId: string;
  monthKey: string;
  amount: number;
  isPaid: boolean;
  paidAt: string | null;
}): Promise<FixedExpensePayment> {
  return mutateDb((db) => {
    const idx = db.fixedExpensePayments.findIndex(
      (p) => p.fixed_expense_id === input.fixedExpenseId && p.month_key === input.monthKey
    );
    const saved: FixedExpensePayment = {
      id: idx >= 0 ? db.fixedExpensePayments[idx].id : generateUUID(),
      fixed_expense_id: input.fixedExpenseId,
      month_key: input.monthKey,
      amount: Number(input.amount),
      is_paid: input.isPaid,
      paid_at: input.paidAt,
    };
    if (idx >= 0) db.fixedExpensePayments[idx] = saved;
    else db.fixedExpensePayments.push(saved);
    return saved;
  });
}

export async function fetchWindowData(monthKeys: string[]): Promise<{
  transactions: Transaction[];
  fixedPayments: FixedExpensePayment[];
}> {
  const db = await readDb();
  if (monthKeys.length === 0) return { transactions: [], fixedPayments: [] };
  const startDate = getMonthRange(monthKeys[0]).start;
  const endDate = getMonthRange(monthKeys[monthKeys.length - 1]).end;
  const monthSet = new Set(monthKeys);

  const transactions = db.transactions
    .filter((tx) => tx.date >= startDate && tx.date <= endDate)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.created_at.localeCompare(a.created_at);
    });

  const fixedPayments = db.fixedExpensePayments.filter((p) => monthSet.has(p.month_key));

  return { transactions, fixedPayments };
}

export async function createTransaction(input: TransactionInsert): Promise<Transaction> {
  return mutateDb((db) => {
    const created: Transaction = {
      ...input,
      id: generateUUID(),
      title: input.title.trim(),
      amount: Number(input.amount),
      notes: input.notes?.trim() ? input.notes.trim() : null,
      created_at: new Date().toISOString(),
    };
    db.transactions.push(created);
    return created;
  });
}

export async function createInstallmentTransactions(
  rows: TransactionInsert[]
): Promise<Transaction[]> {
  return mutateDb((db) => {
    const nowIso = new Date().toISOString();
    const created: Transaction[] = rows.map((input) => ({
      ...input,
      id: generateUUID(),
      title: input.title.trim(),
      amount: Number(input.amount),
      notes: input.notes?.trim() ? input.notes.trim() : null,
      created_at: nowIso,
    }));
    db.transactions.push(...created);
    return created;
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
  return mutateDb((db) => {
    const idx = db.transactions.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('Lançamento não encontrado.');
    const current = db.transactions[idx];
    const updated: Transaction = {
      ...current,
      title: patch.title !== undefined ? patch.title.trim() : current.title,
      amount: patch.amount !== undefined ? Number(patch.amount) : current.amount,
      category_id: patch.category_id !== undefined ? patch.category_id : current.category_id,
      date: patch.date !== undefined ? patch.date : current.date,
      notes:
        patch.notes !== undefined
          ? patch.notes?.trim()
            ? patch.notes.trim()
            : null
          : current.notes,
      classification_source:
        patch.classification_source !== undefined
          ? patch.classification_source
          : current.classification_source,
    };
    db.transactions[idx] = updated;
    return updated;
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
  return mutateDb((db) => {
    db.transactions = db.transactions.map((tx) => {
      if (tx.installment_group_id !== groupId) return tx;
      return {
        ...tx,
        title: patch.title !== undefined ? patch.title.trim() : tx.title,
        amount: patch.amount !== undefined ? Number(patch.amount) : tx.amount,
        category_id: patch.category_id !== undefined ? patch.category_id : tx.category_id,
        notes:
          patch.notes !== undefined
            ? patch.notes?.trim()
              ? patch.notes.trim()
              : null
            : tx.notes,
      };
    });
  });
}

export async function deleteTransaction(id: string): Promise<void> {
  return mutateDb((db) => {
    db.transactions = db.transactions.filter((t) => t.id !== id);
  });
}

export async function deleteInstallmentSeries(groupId: string): Promise<void> {
  return mutateDb((db) => {
    db.transactions = db.transactions.filter((t) => t.installment_group_id !== groupId);
  });
}

export async function fetchIncomesByMonth(monthKey: string): Promise<Transaction[]> {
  const db = await readDb();
  const { start, end } = getMonthRange(monthKey);
  return db.transactions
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
  const db = await readDb();
  return [...db.investments].sort((a, b) => {
    if (a.is_archived !== b.is_archived) return a.is_archived ? 1 : -1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export async function createInvestment(input: InvestmentInsert): Promise<Investment> {
  return mutateDb((db) => {
    const nowIso = new Date().toISOString();
    const created: Investment = {
      id: generateUUID(),
      name: input.name.trim(),
      category: input.category,
      institution: input.institution?.trim() ? input.institution.trim() : null,
      current_balance: Math.max(0, Number(input.current_balance) || 0),
      notes: input.notes?.trim() ? input.notes.trim() : null,
      is_archived: false,
      created_at: nowIso,
      updated_at: nowIso,
    };
    db.investments.push(created);
    return created;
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
  return mutateDb((db) => {
    const idx = db.investments.findIndex((i) => i.id === id);
    if (idx < 0) throw new Error('Investimento não encontrado.');
    const current = db.investments[idx];
    const updated: Investment = {
      ...current,
      name: patch.name !== undefined ? patch.name.trim() : current.name,
      category: patch.category !== undefined ? patch.category : current.category,
      institution:
        patch.institution !== undefined
          ? patch.institution?.trim()
            ? patch.institution.trim()
            : null
          : current.institution,
      current_balance:
        patch.current_balance !== undefined
          ? Math.max(0, Number(patch.current_balance) || 0)
          : current.current_balance,
      notes:
        patch.notes !== undefined
          ? patch.notes?.trim()
            ? patch.notes.trim()
            : null
          : current.notes,
      is_archived: patch.is_archived !== undefined ? patch.is_archived : current.is_archived,
      updated_at: new Date().toISOString(),
    };
    db.investments[idx] = updated;
    return updated;
  });
}

export async function deleteInvestment(id: string): Promise<void> {
  return mutateDb((db) => {
    db.investments = db.investments.filter((i) => i.id !== id);
    db.investmentMovements = db.investmentMovements.filter((m) => m.investment_id !== id);
  });
}

export async function fetchInvestmentMovements(): Promise<InvestmentMovement[]> {
  const db = await readDb();
  return [...db.investmentMovements].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.created_at.localeCompare(a.created_at);
  });
}

export async function createInvestmentMovement(
  input: InvestmentMovementInsert,
  options?: { syncBalance?: boolean }
): Promise<InvestmentMovement> {
  return mutateDb((db) => {
    const syncBalance = options?.syncBalance !== false;
    const nowIso = new Date().toISOString();
    const amount = Number(input.amount);
    const created: InvestmentMovement = {
      id: generateUUID(),
      investment_id: input.investment_id,
      type: input.type,
      amount,
      date: input.date,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      created_at: nowIso,
    };
    db.investmentMovements.push(created);

    if (syncBalance) {
      const idx = db.investments.findIndex((i) => i.id === input.investment_id);
      if (idx >= 0) {
        const current = Number(db.investments[idx].current_balance) || 0;
        const next =
          input.type === 'contribution'
            ? Math.round((current + amount) * 100) / 100
            : Math.max(0, Math.round((current - amount) * 100) / 100);
        db.investments[idx] = {
          ...db.investments[idx],
          current_balance: next,
          updated_at: nowIso,
        };
      }
    }

    return created;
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
  return mutateDb((db) => {
    const idx = db.investmentMovements.findIndex((m) => m.id === id);
    if (idx < 0) throw new Error('Movimentação não encontrada.');
    const current = db.investmentMovements[idx];
    const updated: InvestmentMovement = {
      ...current,
      investment_id:
        patch.investment_id !== undefined ? patch.investment_id : current.investment_id,
      type: patch.type !== undefined ? patch.type : current.type,
      amount: patch.amount !== undefined ? Number(patch.amount) : current.amount,
      date: patch.date !== undefined ? patch.date : current.date,
      notes:
        patch.notes !== undefined
          ? patch.notes?.trim()
            ? patch.notes.trim()
            : null
          : current.notes,
    };
    db.investmentMovements[idx] = updated;
    return updated;
  });
}

export async function deleteInvestmentMovement(
  id: string,
  options?: { revertBalance?: boolean }
): Promise<void> {
  return mutateDb((db) => {
    const target = db.investmentMovements.find((m) => m.id === id);
    db.investmentMovements = db.investmentMovements.filter((m) => m.id !== id);
    if (options?.revertBalance && target) {
      const idx = db.investments.findIndex((i) => i.id === target.investment_id);
      if (idx >= 0) {
        const current = Number(db.investments[idx].current_balance) || 0;
        const next =
          target.type === 'contribution'
            ? Math.max(0, Math.round((current - Number(target.amount)) * 100) / 100)
            : Math.round((current + Number(target.amount)) * 100) / 100;
        db.investments[idx] = {
          ...db.investments[idx],
          current_balance: next,
          updated_at: new Date().toISOString(),
        };
      }
    }
  });
}

export async function fetchAllDataForExport(): Promise<LocalDatabaseState> {
  const db = await readDb();
  return {
    categories: [...db.categories].sort((a, b) =>
      a.type !== b.type ? a.type.localeCompare(b.type) : a.name.localeCompare(b.name, 'pt-BR')
    ),
    transactions: [...db.transactions].sort((a, b) => a.date.localeCompare(b.date)),
    fixedExpenses: [...db.fixedExpenses].sort((a, b) =>
      a.due_day !== b.due_day ? a.due_day - b.due_day : a.title.localeCompare(b.title, 'pt-BR')
    ),
    fixedExpensePayments: [...db.fixedExpensePayments].sort((a, b) =>
      a.month_key.localeCompare(b.month_key)
    ),
    investments: [...db.investments].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    investmentMovements: [...db.investmentMovements].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function loadDemoData(baseMonthKey?: string): Promise<void> {
  const task = writeQueue.then(async () => {
    const demo = createDemoDataset(baseMonthKey);
    await AsyncStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(demo));
    notifyListeners();
  });
  writeQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}

export async function resetLocalData(): Promise<void> {
  const task = writeQueue.then(async () => {
    const empty = createEmptyDatabase();
    await AsyncStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(empty));
    notifyListeners();
  });
  writeQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}
