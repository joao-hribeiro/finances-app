import { colors } from '@/theme/tokens';
import type {
  Category,
  CategoryBreakdownItem,
  FixedExpense,
  FixedExpenseMonthItem,
  FixedExpensePayment,
  MonthlyEvolutionPoint,
  MonthlySummary,
  Transaction,
} from '@/types/finance';
import {
  formatMonthLabel,
  formatMonthShort,
  getLastNMonthKeys,
  getMonthKeyFromIsoDate,
} from './dates';

export function buildCategoriesMap(categories: Category[]): Map<string, Category> {
  const map = new Map<string, Category>();
  for (const cat of categories) {
    map.set(cat.id, cat);
  }
  return map;
}

export function getFixedExpensesForMonth(
  fixedExpenses: FixedExpense[],
  payments: FixedExpensePayment[],
  categoriesMap: Map<string, Category>,
  monthKey: string
): FixedExpenseMonthItem[] {
  const paymentByFixedId = new Map<string, FixedExpensePayment>();
  for (const payment of payments) {
    if (payment.month_key === monthKey) {
      paymentByFixedId.set(payment.fixed_expense_id, payment);
    }
  }

  const items: FixedExpenseMonthItem[] = [];

  for (const fe of fixedExpenses) {
    const payment = paymentByFixedId.get(fe.id) ?? null;
    const startMonthKey = fe.created_at ? getMonthKeyFromIsoDate(fe.created_at) : null;

    if (!fe.is_active) {
      // Inativos aparecem apenas em meses onde houve pagamento efetivado
      if (!payment?.is_paid) continue;
    } else if (!payment && startMonthKey && monthKey < startMonthKey) {
      // Ativos sem pagamento explícito não entram antes do mês de criação/início
      continue;
    }

    const effectiveAmount = payment ? Number(payment.amount) : Number(fe.default_amount);
    const isOverridden = payment
      ? Math.abs(Number(payment.amount) - Number(fe.default_amount)) > 0.001
      : false;

    items.push({
      fixedExpense: fe,
      category: categoriesMap.get(fe.category_id) ?? null,
      payment,
      effectiveAmount,
      isPaid: payment?.is_paid ?? false,
      paidAt: payment?.paid_at ?? null,
      isOverridden,
    });
  }

  items.sort((a, b) => {
    if (a.fixedExpense.due_day !== b.fixedExpense.due_day) {
      return a.fixedExpense.due_day - b.fixedExpense.due_day;
    }
    return a.fixedExpense.title.localeCompare(b.fixedExpense.title, 'pt-BR');
  });

  return items;
}

export function computeMonthlySummary(
  transactions: Transaction[],
  fixedMonthItems: FixedExpenseMonthItem[],
  monthKey: string
): MonthlySummary {
  let totalIncome = 0;
  let eventualExpenses = 0;
  let installmentExpenses = 0;

  for (const tx of transactions) {
    if (getMonthKeyFromIsoDate(tx.date) !== monthKey) continue;
    const amount = Number(tx.amount);
    if (tx.type === 'income') {
      totalIncome += amount;
    } else if (tx.is_installment) {
      installmentExpenses += amount;
    } else {
      eventualExpenses += amount;
    }
  }

  let fixedExpensesTotal = 0;
  let fixedPaidTotal = 0;
  let fixedPendingTotal = 0;
  let fixedPaidCount = 0;

  for (const item of fixedMonthItems) {
    fixedExpensesTotal += item.effectiveAmount;
    if (item.isPaid) {
      fixedPaidTotal += item.effectiveAmount;
      fixedPaidCount += 1;
    } else {
      fixedPendingTotal += item.effectiveAmount;
    }
  }

  const totalExpenses = eventualExpenses + installmentExpenses + fixedExpensesTotal;
  const balance = totalIncome - totalExpenses;

  return {
    monthKey,
    totalIncome: round2(totalIncome),
    eventualExpenses: round2(eventualExpenses),
    installmentExpenses: round2(installmentExpenses),
    fixedExpensesTotal: round2(fixedExpensesTotal),
    fixedPaidTotal: round2(fixedPaidTotal),
    fixedPendingTotal: round2(fixedPendingTotal),
    fixedPaidCount,
    fixedTotalCount: fixedMonthItems.length,
    totalExpenses: round2(totalExpenses),
    balance: round2(balance),
  };
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  fixedMonthItems: FixedExpenseMonthItem[],
  categoriesMap: Map<string, Category>,
  monthKey: string
): CategoryBreakdownItem[] {
  const totalsByCategory = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (getMonthKeyFromIsoDate(tx.date) !== monthKey) continue;
    totalsByCategory.set(
      tx.category_id,
      (totalsByCategory.get(tx.category_id) ?? 0) + Number(tx.amount)
    );
  }

  for (const item of fixedMonthItems) {
    const catId = item.fixedExpense.category_id;
    totalsByCategory.set(catId, (totalsByCategory.get(catId) ?? 0) + item.effectiveAmount);
  }

  let grandTotal = 0;
  for (const value of totalsByCategory.values()) {
    grandTotal += value;
  }

  if (grandTotal <= 0) return [];

  const entries = Array.from(totalsByCategory.entries())
    .map(([categoryId, amount]) => {
      const cat = categoriesMap.get(categoryId);
      return {
        categoryId,
        name: cat?.name ?? 'Sem categoria',
        icon: cat?.icon ?? 'tag',
        amount: round2(amount),
        percentage: (amount / grandTotal) * 100,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return entries.map((entry, idx) => ({
    ...entry,
    color: colors.chartScale[Math.min(idx, colors.chartScale.length - 1)],
  }));
}

export function computeSixMonthEvolution(
  transactions: Transaction[],
  fixedExpenses: FixedExpense[],
  payments: FixedExpensePayment[],
  categoriesMap: Map<string, Category>,
  endMonthKey: string
): MonthlyEvolutionPoint[] {
  const monthKeys = getLastNMonthKeys(endMonthKey, 6);

  return monthKeys.map((monthKey) => {
    const fixedItems = getFixedExpensesForMonth(fixedExpenses, payments, categoriesMap, monthKey);
    const summary = computeMonthlySummary(transactions, fixedItems, monthKey);
    return {
      monthKey,
      shortLabel: formatMonthShort(monthKey),
      fullLabel: formatMonthLabel(monthKey),
      income: summary.totalIncome,
      expenses: summary.totalExpenses,
      balance: summary.balance,
    };
  });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
