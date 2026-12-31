import { getSupabaseClient } from '@/lib/supabase';
import type {
  Category,
  ClassificationSource,
  FixedExpense,
  FixedExpensePayment,
  Transaction,
  TransactionInsert,
  TransactionType,
} from '@/types/finance';
import { normalizeHexColor } from '@/utils/categoryColors';
import { buildDateInMonth, getMonthRange } from '@/utils/dates';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase não está configurado. Configure em Ajustes → Armazenamento e sincronização.'
    );
  }
  return client;
}

export function isSchemaMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: string; message?: string };
  if (record.code === '42P01' || record.code === 'PGRST205') return true;
  if (
    typeof record.message === 'string' &&
    (record.message.includes('Could not find the table') ||
      (record.message.includes('relation') && record.message.includes('does not exist')))
  ) {
    return true;
  }
  return false;
}

function isMissingColorColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: string; message?: string };
  if (
    (record.code === '42703' || record.code === 'PGRST204') &&
    typeof record.message === 'string' &&
    record.message.toLowerCase().includes('color')
  ) {
    return true;
  }
  return false;
}

function normalizeCategory(row: Category): Category {
  return {
    ...row,
    color: row.color ?? null,
    is_archived: Boolean(row.is_archived),
  };
}

function normalizeTransaction(row: Transaction): Transaction {
  return {
    ...row,
    amount: Number(row.amount),
    is_installment: Boolean(row.is_installment),
    installment_number:
      row.installment_number !== null && row.installment_number !== undefined
        ? Number(row.installment_number)
        : null,
    installment_total:
      row.installment_total !== null && row.installment_total !== undefined
        ? Number(row.installment_total)
        : null,
  };
}

function normalizeFixedExpense(row: FixedExpense): FixedExpense {
  return {
    ...row,
    default_amount: Number(row.default_amount),
    due_day: Number(row.due_day),
    is_active: Boolean(row.is_active),
  };
}

function normalizeFixedPayment(row: FixedExpensePayment): FixedExpensePayment {
  return {
    ...row,
    amount: Number(row.amount),
    is_paid: Boolean(row.is_paid),
  };
}

export async function fetchCategories(): Promise<Category[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('categories')
    .select('*')
    .order('type', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => normalizeCategory(row as Category));
}

export async function createCategory(input: {
  name: string;
  type: TransactionType;
  icon: string;
  color?: string | null;
}): Promise<Category> {
  const client = requireClient();
  const payload: Record<string, unknown> = {
    name: input.name.trim(),
    type: input.type,
    icon: input.icon,
    is_archived: false,
  };
  if (input.color !== undefined) {
    payload.color = normalizeHexColor(input.color);
  }
  const { data, error } = await client
    .from('categories')
    .insert(payload)
    .select('*')
    .single();
  if (error) {
    if (isMissingColorColumnError(error)) {
      throw new Error(
        'A coluna "color" ainda não existe no Supabase. Execute novamente o supabase/schema.sql atualizado no SQL Editor.'
      );
    }
    throw error;
  }
  return normalizeCategory(data as Category);
}

export async function updateCategory(
  id: string,
  patch: { name?: string; icon?: string; color?: string | null; is_archived?: boolean }
): Promise<Category> {
  const client = requireClient();
  const payload: Record<string, unknown> = {};
  if (patch.name !== undefined) payload.name = patch.name.trim();
  if (patch.icon !== undefined) payload.icon = patch.icon;
  if (patch.color !== undefined) payload.color = normalizeHexColor(patch.color);
  if (patch.is_archived !== undefined) payload.is_archived = patch.is_archived;

  const { data, error } = await client
    .from('categories')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (isMissingColorColumnError(error)) {
      throw new Error(
        'A coluna "color" ainda não existe no Supabase. Execute novamente o supabase/schema.sql atualizado no SQL Editor.'
      );
    }
    throw error;
  }
  return normalizeCategory(data as Category);
}

export async function fetchFixedExpenses(): Promise<FixedExpense[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('fixed_expenses')
    .select('*')
    .order('due_day', { ascending: true })
    .order('title', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => normalizeFixedExpense(row as FixedExpense));
}

export async function createFixedExpense(input: {
  title: string;
  default_amount: number;
  category_id: string;
  due_day: number;
}): Promise<FixedExpense> {
  const client = requireClient();
  const { data, error } = await client
    .from('fixed_expenses')
    .insert({
      title: input.title.trim(),
      default_amount: input.default_amount,
      category_id: input.category_id,
      due_day: input.due_day,
      is_active: true,
    })
    .select('*')
    .single();
  if (error) throw error;
  return normalizeFixedExpense(data as FixedExpense);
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
  const client = requireClient();
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.title = patch.title.trim();
  if (patch.default_amount !== undefined) payload.default_amount = patch.default_amount;
  if (patch.category_id !== undefined) payload.category_id = patch.category_id;
  if (patch.due_day !== undefined) payload.due_day = patch.due_day;
  if (patch.is_active !== undefined) payload.is_active = patch.is_active;

  const { data, error } = await client
    .from('fixed_expenses')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return normalizeFixedExpense(data as FixedExpense);
}

export async function upsertFixedExpensePayment(input: {
  fixedExpenseId: string;
  monthKey: string;
  amount: number;
  isPaid: boolean;
  paidAt: string | null;
}): Promise<FixedExpensePayment> {
  const client = requireClient();
  const { data, error } = await client
    .from('fixed_expense_payments')
    .upsert(
      {
        fixed_expense_id: input.fixedExpenseId,
        month_key: input.monthKey,
        amount: input.amount,
        is_paid: input.isPaid,
        paid_at: input.paidAt,
      },
      { onConflict: 'fixed_expense_id,month_key' }
    )
    .select('*')
    .single();
  if (error) throw error;
  return normalizeFixedPayment(data as FixedExpensePayment);
}

export async function fetchWindowData(monthKeys: string[]): Promise<{
  transactions: Transaction[];
  fixedPayments: FixedExpensePayment[];
}> {
  const client = requireClient();
  if (monthKeys.length === 0) return { transactions: [], fixedPayments: [] };

  const startDate = getMonthRange(monthKeys[0]).start;
  const endDate = getMonthRange(monthKeys[monthKeys.length - 1]).end;

  const [txRes, payRes] = await Promise.all([
    client
      .from('transactions')
      .select('*')
      .gte('date', startDate)
      .lte('date', endDate)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false }),
    client
      .from('fixed_expense_payments')
      .select('*')
      .gte('month_key', monthKeys[0])
      .lte('month_key', monthKeys[monthKeys.length - 1]),
  ]);

  if (txRes.error) throw txRes.error;
  if (payRes.error) throw payRes.error;

  return {
    transactions: (txRes.data ?? []).map((row) => normalizeTransaction(row as Transaction)),
    fixedPayments: (payRes.data ?? []).map((row) =>
      normalizeFixedPayment(row as FixedExpensePayment)
    ),
  };
}

export async function createTransaction(input: TransactionInsert): Promise<Transaction> {
  const client = requireClient();
  const { data, error } = await client
    .from('transactions')
    .insert(input)
    .select('*')
    .single();
  if (error) throw error;
  return normalizeTransaction(data as Transaction);
}

export async function createInstallmentTransactions(
  rows: TransactionInsert[]
): Promise<Transaction[]> {
  const client = requireClient();
  const { data, error } = await client.from('transactions').insert(rows).select('*');
  if (error) throw error;
  return (data ?? []).map((row) => normalizeTransaction(row as Transaction));
}

export async function updateTransaction(
  id: string,
  patch: {
    title?: string;
    amount?: number;
    category_id?: string;
    date?: string;
    notes?: string | null;
    institution?: string | null;
    classification_source?: ClassificationSource | null;
  }
): Promise<Transaction> {
  const client = requireClient();
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.title = patch.title.trim();
  if (patch.amount !== undefined) payload.amount = patch.amount;
  if (patch.category_id !== undefined) payload.category_id = patch.category_id;
  if (patch.date !== undefined) payload.date = patch.date;
  if (patch.notes !== undefined) payload.notes = patch.notes?.trim() ? patch.notes.trim() : null;
  if (patch.institution !== undefined) {
    payload.institution = patch.institution?.trim() ? patch.institution.trim() : null;
  }
  if (patch.classification_source !== undefined) {
    payload.classification_source = patch.classification_source;
  }

  const { data, error } = await client
    .from('transactions')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return normalizeTransaction(data as Transaction);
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
  const client = requireClient();
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.title = patch.title.trim();
  if (patch.amount !== undefined) payload.amount = patch.amount;
  if (patch.category_id !== undefined) payload.category_id = patch.category_id;
  if (patch.notes !== undefined) payload.notes = patch.notes?.trim() ? patch.notes.trim() : null;

  const { error } = await client
    .from('transactions')
    .update(payload)
    .eq('installment_group_id', groupId);
  if (error) throw error;
}

export async function deleteTransaction(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('transactions').delete().eq('id', id);
  if (error) throw error;
}

export async function deleteInstallmentSeries(groupId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('transactions')
    .delete()
    .eq('installment_group_id', groupId);
  if (error) throw error;
}

export async function fetchIncomesByMonth(monthKey: string): Promise<Transaction[]> {
  const client = requireClient();
  const { start, end } = getMonthRange(monthKey);
  const { data, error } = await client
    .from('transactions')
    .select('*')
    .eq('type', 'income')
    .gte('date', start)
    .lte('date', end)
    .order('date', { ascending: true })
    .order('title', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => normalizeTransaction(row as Transaction));
}

export async function duplicateIncomesToMonth(
  incomes: Transaction[],
  targetMonthKey: string
): Promise<Transaction[]> {
  const client = requireClient();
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
  const { data, error } = await client.from('transactions').insert(rows).select('*');
  if (error) throw error;
  return (data ?? []).map((row) => normalizeTransaction(row as Transaction));
}

export async function fetchAllDataForExport(): Promise<{
  categories: Category[];
  transactions: Transaction[];
  fixedExpenses: FixedExpense[];
  fixedExpensePayments: FixedExpensePayment[];
}> {
  const client = requireClient();
  const [catRes, txRes, feRes, payRes] = await Promise.all([
    client.from('categories').select('*').order('type').order('name'),
    client.from('transactions').select('*').order('date', { ascending: true }),
    client.from('fixed_expenses').select('*').order('due_day').order('title'),
    client.from('fixed_expense_payments').select('*').order('month_key', { ascending: true }),
  ]);

  if (catRes.error) throw catRes.error;
  if (txRes.error) throw txRes.error;
  if (feRes.error) throw feRes.error;
  if (payRes.error) throw payRes.error;

  return {
    categories: (catRes.data ?? []).map((row) => normalizeCategory(row as Category)),
    transactions: (txRes.data ?? []).map((row) => normalizeTransaction(row as Transaction)),
    fixedExpenses: (feRes.data ?? []).map((row) => normalizeFixedExpense(row as FixedExpense)),
    fixedExpensePayments: (payRes.data ?? []).map((row) =>
      normalizeFixedPayment(row as FixedExpensePayment)
    ),
  };
}
